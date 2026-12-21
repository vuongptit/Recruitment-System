package email

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"fmt"
	"mime"
	"net"
	"net/mail"
	"net/smtp"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	Host, Username, Password, From   string
	Port                             int
	Auth, StartTLS, StartTLSRequired bool
}

func FromEnvironment() (Config, error) {
	c := Config{Host: strings.TrimSpace(os.Getenv("SMTP_HOST")), Username: os.Getenv("SMTP_USERNAME"), Password: os.Getenv("SMTP_PASSWORD"), From: os.Getenv("SMTP_FROM"), Port: 587}
	if c.Host == "" {
		return c, nil
	}
	if value := os.Getenv("SMTP_PORT"); value != "" {
		port, err := strconv.Atoi(value)
		if err != nil || port < 1 || port > 65535 {
			return c, fmt.Errorf("invalid SMTP_PORT")
		}
		c.Port = port
	}
	for _, item := range []struct {
		key      string
		target   *bool
		fallback bool
	}{
		{"SMTP_AUTH", &c.Auth, c.Username != ""}, {"SMTP_STARTTLS", &c.StartTLS, true}, {"SMTP_STARTTLS_REQUIRED", &c.StartTLSRequired, true},
	} {
		*item.target = item.fallback
		if value := os.Getenv(item.key); value != "" {
			parsed, err := strconv.ParseBool(value)
			if err != nil {
				return c, fmt.Errorf("invalid %s", item.key)
			}
			*item.target = parsed
		}
	}
	if _, err := mail.ParseAddress(c.From); err != nil {
		return c, fmt.Errorf("invalid SMTP_FROM")
	}
	if c.Auth && (c.Username == "" || c.Password == "") {
		return c, fmt.Errorf("SMTP authentication credentials are required")
	}
	if c.Port != 465 && c.StartTLSRequired && !c.StartTLS {
		return c, fmt.Errorf("SMTP_STARTTLS_REQUIRED requires SMTP_STARTTLS")
	}
	return c, nil
}

type Sender struct{ Config Config }

func (s *Sender) Send(ctx context.Context, to, subject, body, key string) error {
	c := s.Config
	from, err := mail.ParseAddress(c.From)
	if err != nil {
		return fmt.Errorf("invalid sender")
	}
	recipient, err := mail.ParseAddress(to)
	if err != nil || recipient.Address != to {
		return fmt.Errorf("invalid recipient")
	}
	conn, err := (&net.Dialer{Timeout: 10 * time.Second}).DialContext(ctx, "tcp", net.JoinHostPort(c.Host, strconv.Itoa(c.Port)))
	if err != nil {
		return err
	}
	defer conn.Close()
	deadline := time.Now().Add(10 * time.Second)
	if value, ok := ctx.Deadline(); ok && value.Before(deadline) {
		deadline = value
	}
	conn.SetDeadline(deadline)
	rawConn := conn
	stop := context.AfterFunc(ctx, func() { rawConn.Close() })
	defer stop()
	tlsConfig := &tls.Config{ServerName: c.Host, MinVersion: tls.VersionTLS12}
	if c.Port == 465 {
		secure := tls.Client(conn, tlsConfig)
		if err = secure.HandshakeContext(ctx); err != nil {
			return err
		}
		conn = secure
	}
	client, err := smtp.NewClient(conn, c.Host)
	if err != nil {
		return err
	}
	defer client.Close()
	if c.Port != 465 && c.StartTLS {
		if ok, _ := client.Extension("STARTTLS"); ok {
			if err = client.StartTLS(tlsConfig); err != nil {
				return err
			}
		} else if c.StartTLSRequired {
			return fmt.Errorf("SMTP server does not support required STARTTLS")
		}
	}
	if c.Auth {
		if err = client.Auth(smtp.PlainAuth("", c.Username, c.Password, c.Host)); err != nil {
			return err
		}
	}
	if err = client.Mail(from.Address); err != nil {
		return err
	}
	if err = client.Rcpt(recipient.Address); err != nil {
		return err
	}
	writer, err := client.Data()
	if err != nil {
		return err
	}
	cleanSubject := strings.NewReplacer("\r", " ", "\n", " ").Replace(subject)
	message := fmt.Sprintf("From: %s\r\nTo: %s\r\nSubject: %s\r\nDate: %s\r\nMessage-ID: <%x@notifications.careerhub>\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n\r\n%s\r\n", from.String(), recipient.String(), mime.QEncoding.Encode("UTF-8", cleanSubject), time.Now().Format(time.RFC1123Z), sha256.Sum256([]byte(key)), body)
	if _, err = writer.Write([]byte(message)); err != nil {
		return err
	}
	if err = writer.Close(); err != nil {
		return err
	}
	// DATA acceptance is the delivery boundary; a failed QUIT must not resend accepted mail.
	_ = client.Quit()
	return nil
}

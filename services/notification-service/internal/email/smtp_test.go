package email

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"github.com/google/uuid"
	"net"
	"net/textproto"
	"notification-service/internal/repository"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestSMTPDeliversUTF8AndSanitizesHeaders(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	message := make(chan string, 1)
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		conn.SetDeadline(time.Now().Add(5 * time.Second))
		reader := textproto.NewReader(bufio.NewReader(conn))
		fmt.Fprint(conn, "220 local test SMTP\r\n")
		for {
			line, err := reader.ReadLine()
			if err != nil {
				return
			}
			switch {
			case strings.HasPrefix(line, "EHLO"):
				fmt.Fprint(conn, "250-localhost\r\n250 8BITMIME\r\n")
			case strings.HasPrefix(line, "MAIL FROM"), strings.HasPrefix(line, "RCPT TO"):
				fmt.Fprint(conn, "250 OK\r\n")
			case line == "DATA":
				fmt.Fprint(conn, "354 send data\r\n")
				body, err := reader.ReadDotBytes()
				if err != nil {
					return
				}
				message <- string(body)
				fmt.Fprint(conn, "250 accepted\r\n")
			case line == "QUIT":
				fmt.Fprint(conn, "221 bye\r\n")
				return
			default:
				fmt.Fprint(conn, "500 unsupported\r\n")
			}
		}
	}()
	host, portText, _ := net.SplitHostPort(listener.Addr().String())
	port, _ := strconv.Atoi(portText)
	sender := &Sender{Config: Config{Host: host, Port: port, From: "CareerHub <sender@example.test>"}}
	err = sender.Send(context.Background(), "recipient@example.test", "Thông báo mới\r\nBcc: injected@example.test", "Bạn có lịch phỏng vấn mới.", "event-001")
	if err != nil {
		t.Fatal(err)
	}
	select {
	case value := <-message:
		if !strings.Contains(value, "Bạn có lịch phỏng vấn mới.") || !strings.Contains(value, "Message-ID:") {
			t.Fatal("missing UTF-8 content or message id")
		}
		if strings.Contains(value, "\nBcc:") {
			t.Fatal("header injection")
		}
	case <-time.After(time.Second):
		t.Fatal("no SMTP message")
	}
}

func TestSMTPRequiredTLSFailsClosed(t *testing.T) {
	listener, _ := net.Listen("tcp", "127.0.0.1:0")
	defer listener.Close()
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		fmt.Fprint(conn, "220 test SMTP\r\n")
		r := bufio.NewReader(conn)
		r.ReadString('\n')
		fmt.Fprint(conn, "250 no-starttls\r\n")
		r.ReadString('\n')
	}()
	host, portText, _ := net.SplitHostPort(listener.Addr().String())
	port, _ := strconv.Atoi(portText)
	sender := &Sender{Config: Config{Host: host, Port: port, From: "sender@example.test", StartTLS: true, StartTLSRequired: true}}
	if err := sender.Send(context.Background(), "recipient@example.test", "Subject", "Body", "tls"); err == nil {
		t.Fatal("must reject a TLS downgrade")
	}
}

func TestSMTPEnvironment(t *testing.T) {
	for _, key := range []string{"SMTP_HOST", "SMTP_PORT", "SMTP_USERNAME", "SMTP_PASSWORD", "SMTP_FROM", "SMTP_AUTH", "SMTP_STARTTLS", "SMTP_STARTTLS_REQUIRED"} {
		t.Setenv(key, "")
	}
	if c, err := FromEnvironment(); err != nil || c.Host != "" {
		t.Fatal("SMTP should be optional")
	}
	t.Setenv("SMTP_HOST", "localhost")
	t.Setenv("SMTP_FROM", "sender@example.test")
	t.Setenv("SMTP_PORT", "2525")
	t.Setenv("SMTP_AUTH", "false")
	t.Setenv("SMTP_STARTTLS", "false")
	t.Setenv("SMTP_STARTTLS_REQUIRED", "false")
	if c, err := FromEnvironment(); err != nil || c.Port != 2525 || c.Auth || c.StartTLS {
		t.Fatal("invalid local SMTP configuration")
	}
	t.Setenv("SMTP_STARTTLS_REQUIRED", "true")
	if _, err := FromEnvironment(); err == nil {
		t.Fatal("contradictory TLS configuration accepted")
	}
}

type testDeliveries struct {
	d      *repository.EmailDelivery
	status string
}

func (s *testDeliveries) Claim(context.Context) (*repository.EmailDelivery, error) { return s.d, nil }
func (s *testDeliveries) Finish(_ context.Context, _ *repository.EmailDelivery, status, _ string) error {
	s.status = status
	return nil
}

type testPreferences struct{ enabled bool }

func (p testPreferences) Recipient(context.Context, uuid.UUID) (string, bool, error) {
	return "recipient@example.test", p.enabled, nil
}

type testSender struct {
	calls int
	fail  bool
}

func (s *testSender) Send(context.Context, string, string, string, string) error {
	s.calls++
	if s.fail {
		return errors.New("SMTP unavailable")
	}
	return nil
}
func TestWorkerPreferenceAndRetries(t *testing.T) {
	for _, tc := range []struct {
		name          string
		enabled, fail bool
		attempt       int
		status        string
		calls         int
	}{
		{"opt out", false, false, 1, "SKIPPED", 0}, {"success", true, false, 1, "SENT", 1}, {"retry", true, true, 1, "PENDING", 1}, {"exhausted", true, true, 5, "FAILED", 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			store := &testDeliveries{d: &repository.EmailDelivery{Attempt: tc.attempt}}
			sender := &testSender{fail: tc.fail}
			w := &Worker{Deliveries: store, Preferences: testPreferences{tc.enabled}, Sender: sender}
			if _, err := w.ProcessOne(context.Background()); err != nil {
				t.Fatal(err)
			}
			if store.status != tc.status || sender.calls != tc.calls {
				t.Fatalf("status=%s calls=%d", store.status, sender.calls)
			}
		})
	}
}

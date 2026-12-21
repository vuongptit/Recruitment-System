package com.recruitment.auth.security.token;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;

class AccessRevocationFilterTest {
  @AfterEach void clearContext() { SecurityContextHolder.clearContext(); }

  @Test
  void oldVersionAndBlacklistReturn401WithoutCallingTheChain() throws Exception {
    var access = mock(TokenAccessContext.class);
    var filter = new AccessRevocationFilter(access);
    UUID user = UUID.randomUUID();
    var jwt = org.springframework.security.oauth2.jwt.Jwt.withTokenValue("token")
        .header("alg", "RS256").subject(user.toString()).claim("jti", UUID.randomUUID().toString())
        .claim("session_version", 4).build();
    SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwt));
    when(access.accepts(user, jwt.getId(), 4)).thenReturn(false);
    var response = new MockHttpServletResponse();
    var chain = mock(jakarta.servlet.FilterChain.class);

    filter.doFilter(new MockHttpServletRequest(), response, chain);

    assertThat(response.getStatus()).isEqualTo(401);
    verifyNoInteractions(chain);
  }

  @Test
  void redisFailureReturns503AndFractionalVersionsCannotBeTruncated() throws Exception {
    var access = mock(TokenAccessContext.class);
    var filter = new AccessRevocationFilter(access);
    UUID user = UUID.randomUUID();
    var jwt = org.springframework.security.oauth2.jwt.Jwt.withTokenValue("token")
        .header("alg", "RS256").subject(user.toString()).claim("jti", UUID.randomUUID().toString())
        .claim("session_version", 2.5).build();
    SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(jwt));
    var response = new MockHttpServletResponse();

    filter.doFilter(new MockHttpServletRequest(), response, mock(jakarta.servlet.FilterChain.class));

    assertThat(response.getStatus()).isEqualTo(401);
    verifyNoInteractions(access);

    SecurityContextHolder.clearContext();
    var validJwt = org.springframework.security.oauth2.jwt.Jwt.withTokenValue("token")
        .header("alg", "RS256").subject(user.toString()).claim("jti", UUID.randomUUID().toString())
        .claim("session_version", 2).build();
    SecurityContextHolder.getContext().setAuthentication(new JwtAuthenticationToken(validJwt));
    when(access.accepts(user, validJwt.getId(), 2)).thenThrow(new com.recruitment.auth.exception.AuthBusinessException(
        "SESSION_STATE_UNAVAILABLE", "unavailable", org.springframework.http.HttpStatus.SERVICE_UNAVAILABLE));
    response = new MockHttpServletResponse();

    filter.doFilter(new MockHttpServletRequest(), response, mock(jakarta.servlet.FilterChain.class));

    assertThat(response.getStatus()).isEqualTo(503);
  }
}

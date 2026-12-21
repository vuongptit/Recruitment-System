package com.recruitment.auth.security.token;

import com.recruitment.auth.exception.AuthBusinessException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.UUID;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.filter.OncePerRequestFilter;

public class AccessRevocationFilter extends OncePerRequestFilter {
  private final TokenAccessContext access;
  public AccessRevocationFilter(TokenAccessContext access) { this.access = access; }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    var authentication = SecurityContextHolder.getContext().getAuthentication();
    if (authentication instanceof JwtAuthenticationToken authenticated) {
      var token = authenticated.getToken();
      Object claim = token.getClaims().get("session_version");
      try {
        long version = TokenAccessContext.parseSessionVersion(claim);
        if (!access.accepts(UUID.fromString(token.getSubject()), token.getId(), version)) {
          reject(response, 401); return;
        }
      } catch (AuthBusinessException exception) { reject(response, exception.status().value()); return; }
      catch (IllegalArgumentException exception) { reject(response, 401); return; }
    }
    chain.doFilter(request, response);
  }

  private static void reject(HttpServletResponse response, int status) throws IOException {
    SecurityContextHolder.clearContext();
    response.setStatus(status);
    response.setContentType("application/json");
    response.setHeader("Cache-Control", "no-store");
    response.getWriter().write(status == 401 ? "{\"error\":\"session_revoked\"}" : "{\"error\":\"session_state_unavailable\"}");
  }
}

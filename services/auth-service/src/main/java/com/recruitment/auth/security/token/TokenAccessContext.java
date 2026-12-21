package com.recruitment.auth.security.token;

import com.recruitment.auth.exception.AuthBusinessException;
import com.recruitment.auth.model.AuthUser;
import com.recruitment.auth.model.UserRole;
import java.util.UUID;
import java.math.BigDecimal;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** Mutable access state is read at issuance and checked independently of JWT signatures. */
@Service
public class TokenAccessContext {
  private static final DefaultRedisScript<Long> MAX_VERSION = new DefaultRedisScript<>("""
      local current = redis.call('GET', KEYS[1])
      if (not current) or tonumber(current) < tonumber(ARGV[1]) then
        redis.call('SET', KEYS[1], ARGV[1])
        return tonumber(ARGV[1])
      end
      return tonumber(current)
      """, Long.class);
  private final StringRedisTemplate redis;
  private final JdbcTemplate jdbc;

  public TokenAccessContext(StringRedisTemplate redis, JdbcTemplate jdbc) {
    this.redis = redis;
    this.jdbc = jdbc;
  }

  public long version(UUID userId) {
    try {
      Long authoritative = jdbc.queryForObject(
          "SELECT access_version FROM auth.users WHERE id = ?", Long.class, userId);
      if (authoritative == null || authoritative < 0) throw new IllegalStateException("Invalid durable access version");
      Long cached = redis.execute(MAX_VERSION, java.util.List.of("auth:user_version:" + userId), Long.toString(authoritative));
      if (cached == null || cached.longValue() != authoritative.longValue()) {
        throw new IllegalStateException("Redis access version differs from durable version");
      }
      return authoritative;
    } catch (RuntimeException exception) {
      throw new AuthBusinessException("SESSION_STATE_UNAVAILABLE", "Session verification is temporarily unavailable", HttpStatus.SERVICE_UNAVAILABLE);
    }
  }

  public UUID companyId(AuthUser user) {
    if (user.getRole() != UserRole.RECRUITER) return null;
    // The current deployment shares PostgreSQL. This lookup occurs only during
    // token issuance, never in chat request handling.
    return jdbc.query("SELECT company_id FROM company.company_members WHERE user_id = ?",
        (row, index) -> row.getObject("company_id", UUID.class), user.getId())
        .stream().findFirst().orElse(null);
  }

  /** Persist a Redis projection event in the caller's auth DB transaction. */
  public void recordVersion(UUID userId, long version) {
    if (version < 0) throw new IllegalArgumentException("access version must be nonnegative");
    jdbc.update("INSERT INTO auth.access_version_outbox(id,user_id,access_version) VALUES (?,?,?) ON CONFLICT (user_id,access_version) DO NOTHING",
        UUID.randomUUID(), userId, version);
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
        @Override public void afterCommit() { publishVersion(userId, version); }
      });
    }
  }

  /** Idempotently advance the Redis projection; never lower a cached epoch. */
  public void publishVersion(UUID userId, long version) {
    try {
      Long cached = redis.execute(MAX_VERSION, java.util.List.of("auth:user_version:" + userId), Long.toString(version));
      if (cached == null || cached < version) throw new IllegalStateException("Redis access version is below durable version");
    } catch (RuntimeException exception) {
      throw new AuthBusinessException("SESSION_STATE_UNAVAILABLE", "Session verification is temporarily unavailable", HttpStatus.SERVICE_UNAVAILABLE);
    }
  }

  public boolean accepts(UUID userId, String tokenId, long version) {
    try {
      String value = redis.opsForValue().get("auth:user_version:" + userId);
      if (value == null) throw new IllegalStateException("Redis access version is missing");
      long current = Long.parseLong(value);
      if (current < 0) throw new IllegalStateException("Invalid Redis access version");
      return current == version && !Boolean.TRUE.equals(redis.hasKey("auth:token_blacklist:" + tokenId));
    } catch (AuthBusinessException exception) { throw exception; }
    catch (RuntimeException exception) {
      throw new AuthBusinessException("SESSION_STATE_UNAVAILABLE", "Session verification is temporarily unavailable", HttpStatus.SERVICE_UNAVAILABLE);
    }
  }

  /** Accept only nonnegative integral JSON numbers; do not truncate floating point claims. */
  public static long parseSessionVersion(Object claim) {
    if (claim == null) return 0;
    if (!(claim instanceof Number number)) throw new IllegalArgumentException("Invalid session version");
    try {
      long version = new BigDecimal(number.toString()).longValueExact();
      if (version < 0) throw new IllegalArgumentException("Invalid session version");
      return version;
    } catch (NumberFormatException | ArithmeticException exception) {
      throw new IllegalArgumentException("Invalid session version", exception);
    }
  }
}

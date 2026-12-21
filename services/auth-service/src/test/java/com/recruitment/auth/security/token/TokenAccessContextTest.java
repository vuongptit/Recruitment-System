package com.recruitment.auth.security.token;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.Mockito.*;
import com.recruitment.auth.exception.AuthBusinessException;
import java.util.UUID;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ValueOperations;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.jdbc.core.JdbcTemplate;

class TokenAccessContextTest {
  @Test
  @SuppressWarnings("unchecked")
  void revokedVersionAndBlacklistedTokenAreRejected() {
    var redis = mock(StringRedisTemplate.class);
    ValueOperations<String, String> values = mock(ValueOperations.class);
    var jdbc = mock(JdbcTemplate.class);
    when(redis.opsForValue()).thenReturn(values);
    var context = new TokenAccessContext(redis, jdbc);
    UUID user = UUID.randomUUID();
    when(values.get("auth:user_version:" + user)).thenReturn("3");
    assertThat(context.accepts(user, "token", 2)).isFalse();
    assertThat(context.accepts(user, "token", 3)).isTrue();
    when(redis.hasKey("auth:token_blacklist:token")).thenReturn(true);
    assertThat(context.accepts(user, "token", 3)).isFalse();
  }

  @Test
  void unavailableRedisIsNotAnAnonymousOrValidSession() {
    var redis = mock(StringRedisTemplate.class);
    var jdbc = mock(JdbcTemplate.class);
    UUID user = UUID.randomUUID();
    when(jdbc.queryForObject("SELECT access_version FROM auth.users WHERE id = ?", Long.class, user)).thenReturn(2L);
    when(redis.execute(any(RedisScript.class), anyList(), any())).thenThrow(new IllegalStateException("Redis unavailable"));
    var context = new TokenAccessContext(redis, jdbc);
    assertThatThrownBy(() -> context.version(user))
        .isInstanceOfSatisfying(AuthBusinessException.class, error -> assertThat(error.status().value()).isEqualTo(503));
  }

  @Test
  @SuppressWarnings("unchecked")
  void durableDatabaseVersionRepairsMissingRedisKeyUsingMaxSet() {
    var redis = mock(StringRedisTemplate.class);
    var jdbc = mock(JdbcTemplate.class);
    UUID user = UUID.randomUUID();
    when(jdbc.queryForObject("SELECT access_version FROM auth.users WHERE id = ?", Long.class, user)).thenReturn(4L);
    when(redis.execute(any(RedisScript.class), anyList(), any())).thenReturn(4L);

    assertThat(new TokenAccessContext(redis, jdbc).version(user)).isEqualTo(4L);
    verify(redis).execute(any(RedisScript.class), eq(List.of("auth:user_version:" + user)), eq("4"));
  }

  @Test
  @SuppressWarnings("unchecked")
  void recruiterCompanyLookupIsIssuanceOnlyAndUsesCompanySchema() {
    var redis = mock(StringRedisTemplate.class);
    var jdbc = mock(JdbcTemplate.class);
    var user = com.recruitment.auth.model.AuthUser.registerOAuth("recruiter@example.test",
        com.recruitment.auth.model.UserRole.RECRUITER, java.time.Instant.now());
    UUID userId = user.getId(), companyId = UUID.randomUUID();
    when(jdbc.query(eq("SELECT company_id FROM company.company_members WHERE user_id = ?"),
        any(RowMapper.class), eq(userId))).thenReturn(List.of(companyId));
    var context = new TokenAccessContext(redis, jdbc);
    assertThat(context.companyId(user)).isEqualTo(companyId);
    verify(jdbc).query(eq("SELECT company_id FROM company.company_members WHERE user_id = ?"),
        any(RowMapper.class), eq(user.getId()));
    verifyNoInteractions(redis);
  }
}

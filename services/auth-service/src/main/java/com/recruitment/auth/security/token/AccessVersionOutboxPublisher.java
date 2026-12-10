package com.recruitment.auth.security.token;

import java.util.List;
import java.util.UUID;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/** Retries durable auth DB -> Redis revocation-version projection until acknowledged. */
@Component
public class AccessVersionOutboxPublisher implements ApplicationRunner {
  private static final Logger log = LoggerFactory.getLogger(AccessVersionOutboxPublisher.class);
  private final JdbcTemplate jdbc;
  private final TokenAccessContext access;
  private volatile UUID reconcileCursor = new UUID(0, 0);

  public AccessVersionOutboxPublisher(JdbcTemplate jdbc, TokenAccessContext access) {
    this.jdbc = jdbc;
    this.access = access;
  }

  /** The web application is not marked ready until every durable epoch is in Redis. */
  @Override
  public void run(ApplicationArguments args) {
    reconcileAllUsers();
  }

  public void reconcileAllUsers() {
    UUID after = new UUID(0, 0);
    while (true) {
      List<PendingVersion> page = readVersionPage(after);
      if (page.isEmpty()) return;
      for (PendingVersion user : page) access.publishVersion(user.userId(), user.version());
      after = page.getLast().userId();
    }
  }

  @Scheduled(fixedDelayString = "${auth.token.access-version-reconcile-delay:30000}")
  public void reconcileBatch() {
    List<PendingVersion> page = readVersionPage(reconcileCursor);
    if (page.isEmpty()) {
      reconcileCursor = new UUID(0, 0);
      page = readVersionPage(reconcileCursor);
    }
    if (page.isEmpty()) return;
    for (PendingVersion user : page) access.publishVersion(user.userId(), user.version());
    reconcileCursor = page.getLast().userId();
  }

  private List<PendingVersion> readVersionPage(UUID after) {
    return jdbc.query("""
        SELECT id, access_version
        FROM auth.users
        WHERE id > ?
        ORDER BY id
        LIMIT 500
        """, (row, index) -> new PendingVersion(null,
            row.getObject("id", UUID.class), row.getLong("access_version")), after);
  }

  @Scheduled(fixedDelayString = "${auth.token.access-version-publish-delay:1000}")
  @Transactional
  public void publishPending() {
    List<PendingVersion> pending = jdbc.query("""
        SELECT id, user_id, access_version
        FROM auth.access_version_outbox
        WHERE published_at IS NULL
        ORDER BY created_at, id
        LIMIT 100
        FOR UPDATE SKIP LOCKED
        """, (row, index) -> new PendingVersion(
            row.getObject("id", UUID.class),
            row.getObject("user_id", UUID.class),
            row.getLong("access_version")));
    for (PendingVersion version : pending) {
      try {
        access.publishVersion(version.userId(), version.version());
        jdbc.update("UPDATE auth.access_version_outbox SET published_at = CURRENT_TIMESTAMP WHERE id = ?", version.id());
      } catch (RuntimeException exception) {
        log.warn("Access-version projection pending after publish failure for user {}", version.userId());
        throw exception;
      }
    }
  }

  private record PendingVersion(UUID id, UUID userId, long version) {}
}

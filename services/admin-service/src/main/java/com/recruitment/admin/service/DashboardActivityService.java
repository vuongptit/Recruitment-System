package com.recruitment.admin.service;

import com.recruitment.admin.dto.statistics.DashboardActivityResponse;
import com.recruitment.admin.dto.statistics.DashboardActivityResponse.Range;
import com.recruitment.admin.dto.statistics.DailyStatisticResponse;
import com.recruitment.admin.dto.statistics.FunnelStageResponse;
import com.recruitment.admin.exception.AdminFailure;
import com.recruitment.admin.infrastructure.client.ServiceGateway;
import com.recruitment.admin.repository.StatisticsRepository;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class DashboardActivityService {
  private static final ZoneId ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
  private final ServiceGateway gateway;
  private final StatisticsRepository repository;
  private final Clock clock;

  @Autowired
  public DashboardActivityService(ServiceGateway gateway, StatisticsRepository repository) {
    this(gateway, repository, Clock.systemUTC());
  }

  DashboardActivityService(ServiceGateway gateway, StatisticsRepository repository, Clock clock) {
    this.gateway = gateway;
    this.repository = repository;
    this.clock = clock;
  }

  @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
  public DashboardActivityResponse activity(Jwt actor, String period, LocalDate from, LocalDate to) {
    gateway.requireCurrentAdmin(actor);
    if ("today".equals(period)) return currentDay();
    Instant observedAt = clock.instant();
    LocalDate today = observedAt.atZone(ZONE).toLocalDate();
    LocalDate first = repository.firstRecordedDate(ZONE);
    boolean all = "all".equals(period);
    switch (period) {
      case "7d" -> { to = today; from = to.minusDays(6); }
      case "30d" -> { to = today; from = to.minusDays(29); }
      case "month" -> {
        to = today;
        from = today.withDayOfMonth(1);
      }
      case "all" -> { to = today; from = first != null && !first.isAfter(to) ? first : to; }
      case "custom" -> {
        StatisticsService.range(from, to);
        if (to.isAfter(today)) throw new AdminFailure(400, "STATISTICS_DAY_NOT_COMPLETE");
      }
      default -> throw new AdminFailure(400, "INVALID_STATISTICS_PERIOD");
    }
    long days = ChronoUnit.DAYS.between(from, to) + 1;
    LocalDate previousTo = all ? null : from.minusDays(1);
    LocalDate previousFrom = all ? null
        : "month".equals(period) ? from.minusMonths(1) : from.minusDays(days);
    boolean partial = to.equals(today);
    Instant start = from.atStartOfDay(ZONE).toInstant();
    Instant end = partial ? observedAt : to.plusDays(1).atStartOfDay(ZONE).toInstant();
    Instant previousStart = all ? null : previousFrom.atStartOfDay(ZONE).toInstant();
    // UTC daily summaries straddle two Vietnamese dates. Bucket the original events instead.
    var rows = repository.recordedActivity(start, end, all, ZONE);
    var totals = sum(rows);
    var previous = all ? null : zeroMetrics(repository.recordedTotals(previousStart, start));
    var counts = repository.funnel(start, end);
    long applied = counts.getOrDefault("APPLIED", 0L);
    var funnel = List.of("APPLIED", "INTERVIEW", "OFFER", "HIRED").stream().map(stage -> {
      long value = counts.getOrDefault(stage, 0L);
      return new FunnelStageResponse(stage, value, applied == 0 ? 0.0 : 100.0 * value / applied);
    }).toList();
    return new DashboardActivityResponse(
        new Range(period, from, to, previousFrom, previousTo, all ? "MONTH" : "DAY", ZONE.getId(),
            start, end, previousStart, all ? null : start), totals, previous,
        rows.stream().map(DailyStatisticResponse::from).toList(), funnel,
        null, first, 0, true, observedAt, partial, List.of());
  }

  private DashboardActivityResponse currentDay() {
    Instant observedAt = clock.instant();
    LocalDate date = observedAt.atZone(ZONE).toLocalDate();
    Instant start = date.atStartOfDay(ZONE).toInstant();
    Instant previousStart = date.minusDays(1).atStartOfDay(ZONE).toInstant();
    Instant previousEnd = previousStart.plus(Duration.between(start, observedAt));
    var hourly = repository.recordedHourly(start, observedAt);
    Map<String, Long> values = new LinkedHashMap<>();
    hourly.forEach(row -> values.merge(row.metric(), row.value(), Long::sum));
    var counts = repository.funnel(start, observedAt);
    long applied = counts.getOrDefault("APPLIED", 0L);
    var funnel = List.of("APPLIED", "INTERVIEW", "OFFER", "HIRED").stream().map(stage -> {
      long value = counts.getOrDefault(stage, 0L);
      return new FunnelStageResponse(stage, value, applied == 0 ? 0.0 : 100.0 * value / applied);
    }).toList();
    return new DashboardActivityResponse(
        new Range("today", date, date, date.minusDays(1), date.minusDays(1), "HOUR", ZONE.getId(),
            start, observedAt, previousStart, previousEnd),
        zeroMetrics(values), zeroMetrics(repository.recordedTotals(previousStart, previousEnd)), List.of(), funnel,
        null, repository.firstRecordedDate(ZONE), 0, true, observedAt, true, hourly);
  }

  private Map<String, Long> sum(List<com.recruitment.admin.model.DailyStatistic> rows) {
    Map<String, Long> values = new LinkedHashMap<>();
    rows.forEach(row -> values.merge(row.metric(), row.value(), Long::sum));
    return zeroMetrics(values);
  }

  private Map<String, Long> zeroMetrics(Map<String, Long> values) {
    Map<String, Long> result = new LinkedHashMap<>();
    for (String key : List.of("JOBS_PUBLISHED", "APPLIED", "INTERVIEW", "OFFER", "HIRED")) result.put(key, values.getOrDefault(key, 0L));
    return result;
  }
}

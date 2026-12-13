"use client";
import { Form } from "@/components/Form";
import { DataRegion } from "@/components/DataRegion";
import { SearchInput } from "@/components/SearchInput";
import { Select } from "@/components/Select";
import { NavigationLink as Link } from "@/components/NavigationFeedback";
import { ArrowRight, BadgeCheck, Building2, MapPin, UsersRound } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui";
import { CompanyMark } from "./discovery/CompanyMark";
import styles from "./discovery/Discovery.module.css";
import { toUserMessage } from "@/lib/apiClient";
import { mergePublicCompanyPage } from "@/lib/companyPublicSearch";
import { type PublicCompanySummary, searchPublicCompanies } from "@/lib/person2Api";

export function CompaniesDirectory({ basePath = "/companies" }: { basePath?: string }) {
  const [draftQuery, setDraftQuery] = useState("");
  const [draftLimit, setDraftLimit] = useState(20);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(20);
  const [cursor, setCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [companies, setCompanies] = useState<PublicCompanySummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [composing, setComposing] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadingRef = useRef(false);

  useEffect(() => {
    if (composing) return;
    const timer = window.setTimeout(() => {
      setQuery(draftQuery.trim());
      setLimit(draftLimit);
      setCursor(null);
      setNextCursor(null);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [composing, draftLimit, draftQuery]);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    loadingRef.current = true;
    setLoading(true);
    setError(null);
    searchPublicCompanies({ q: query || undefined, limit, cursor }, controller.signal)
      .then((response) => {
        if (!active) return;
        setCompanies((current) => mergePublicCompanyPage(current, response.data, cursor !== null));
        setLoading(false);
        setHasMore(Boolean(response.meta?.hasMore));
        setNextCursor(typeof response.meta?.nextCursor === "string" ? response.meta.nextCursor : null);
      })
      .catch((reason: unknown) => {
        if (active) setError(reason);
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          loadingRef.current = false;
        }
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [cursor, limit, query, reloadKey]);

  const loadMore = useCallback(() => {
    if (!hasMore || !nextCursor || loadingRef.current) return;
    loadingRef.current = true;
    setCursor(nextCursor);
  }, [hasMore, nextCursor]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore();
      },
      { rootMargin: "160px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, loadMore]);

  return (
    <main className={`${styles.page} ${styles.directoryPage} company-directory-full`}>
      <nav className={`${styles.breadcrumb} ${styles.directoryInner}`} aria-label="Đường dẫn">
        <Link href="/">Trang chủ</Link>
        <span aria-hidden="true">/</span>
        <span>Công ty</span>
      </nav>
      <section className={`${styles.directoryHero} ${styles.directoryHeroWide}`}>
        <div className={styles.directoryHeroInner}>
          <div>
            <span className={styles.verified}>
              <BadgeCheck size={16} aria-hidden="true" />
              Kết nối với doanh nghiệp đã xác minh
            </span>
            <h1>Khám phá doanh nghiệp</h1>
            <p className="page-description">Tìm hiểu doanh nghiệp để chọn nơi làm việc phù hợp.</p>
            <Form
              role="search"
              aria-label="Tìm công ty"
              className={styles.directorySearch}
              onSubmit={(event) => {
                event.preventDefault();
                setQuery(draftQuery.trim());
                setLimit(draftLimit);
                setCursor(null);
                setNextCursor(null);
                setReloadKey((value) => value + 1);
              }}
            >
              <label className="sr-only" htmlFor="company-search">
                Tên công ty
              </label>
              <SearchInput
                loading={loading && !!draftQuery.trim()}
                surface="white"
                ref={searchRef}
                id="company-search"
                type="search"
                value={draftQuery}
                placeholder="Nhập tên công ty bạn muốn tìm"
                onCompositionStart={() => setComposing(true)}
                onCompositionEnd={(event) => {
                  setComposing(false);
                  setDraftQuery(event.currentTarget.value);
                }}
                onChange={(event) => setDraftQuery(event.target.value)}
                aria-label="Tên công ty"
              />
              <button className="btn btn-primary" type="submit">
                Tìm công ty
              </button>
            </Form>
          </div>
          <Building2 aria-hidden="true" />
        </div>
      </section>

      <section className={`${styles.directoryResults} ${styles.directoryInner} company-search-results`} aria-busy={loading}>
        <div className={styles.resultHeader}>
          <div>
            <h2>Doanh nghiệp đã xác minh</h2>
            <p>
              {query ? `Kết quả cho “${query}” · ` : ""}
              {companies.length.toLocaleString("vi-VN")} doanh nghiệp đã hiển thị
            </p>
          </div>
          <div className={`${styles.sortControl} filter-bar`}>
            <label htmlFor="company-limit">Số kết quả mỗi lần</label>
            <Select id="company-limit" value={draftLimit} onChange={(event) => setDraftLimit(Number(event.target.value))}>
              <option value={10}>10 công ty</option>
              <option value={20}>20 công ty</option>
              <option value={50}>50 công ty</option>
            </Select>
          </div>
        </div>
        {error ? (
          <ErrorState
            variant={companies.length ? "inline-error" : "error"}
            message={toUserMessage(error)}
            onRetry={() => setReloadKey((value) => value + 1)}
          />
        ) : null}

        {!loading && !error && companies.length === 0 ? (
          <EmptyState
            title="Chưa có công ty phù hợp"
            description="Thử từ khóa ngắn hơn hoặc xóa bộ lọc để xem tất cả doanh nghiệp."
          />
        ) : null}
        {loading && companies.length === 0 ? (
          <LoadingState label="Đang tìm công ty" />
        ) : (
          <DataRegion as="div" className={`${styles.directoryGrid} `} loading={loading}>
            {companies.map((company) => (
              <Link
                className={`${styles.directoryCard} company-search-card`}
                href={`${basePath}/${company.id}`}
                prefetch={false}
                key={company.id}
                aria-label={`Xem hồ sơ ${company.name}`}
              >
                <div className={styles.directoryCardCover} aria-hidden="true" />
                <div className={styles.directoryCardBody}>
                  <div className={styles.directoryCardIdentity}>
                    <CompanyMark name={company.name} src={company.logoUrl} />
                    <span className={styles.verified}>
                      <BadgeCheck size={14} aria-hidden="true" />
                      Đã xác minh
                    </span>
                  </div>
                  <h3>{company.name}</h3>
                  <p>{company.industry || "Chưa cập nhật lĩnh vực"}</p>
                  <p>
                    <UsersRound size={14} aria-hidden="true" />
                    {company.size || "Chưa cập nhật quy mô"}
                  </p>
                  <p>
                    <MapPin size={14} aria-hidden="true" />
                    {company.address || "Chưa cập nhật địa chỉ"}
                  </p>
                  <div className={styles.directoryCardFooter}>
                    Hồ sơ & việc đang tuyển <ArrowRight size={17} aria-hidden="true" />
                  </div>
                </div>
              </Link>
            ))}
          </DataRegion>
        )}
        {loading && companies.length > 0 ? (
          <p className="status-line" role="status">
            Đang tải thêm doanh nghiệp…
          </p>
        ) : null}
        <div ref={sentinelRef} className="company-search-sentinel" aria-hidden="true" />
        {hasMore ? (
          <button className="btn btn-secondary" type="button" disabled={loading} onClick={loadMore}>
            Tải thêm công ty
          </button>
        ) : companies.length > 0 ? (
          <p className="status-line">Đã hiển thị hết kết quả.</p>
        ) : null}
      </section>
    </main>
  );
}

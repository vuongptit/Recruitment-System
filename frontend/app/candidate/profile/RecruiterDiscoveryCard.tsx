"use client";

import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import Link from "next/link";
import { Eye } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { StatusBadge } from "@/components/ui";
import { ApiClientError } from "@/lib/apiClient";
import { getRecruiterDiscovery, person1Error, saveRecruiterDiscovery, type CandidateCv, type RecruiterDiscovery } from "@/lib/person1Api";
import styles from "./CandidateProfile.module.css";
import { InlineAlert } from "@/components/InlineAlert";

export function RecruiterDiscoveryCard({ cvs, cvLoading, cvError, hasFullName }: {
  cvs: CandidateCv[];
  cvLoading: boolean;
  cvError: boolean;
  hasFullName: boolean;
}) {
  const [discovery, setDiscovery] = useState<RecruiterDiscovery>();
  const [selectedCv, setSelectedCv] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [reloadRequired, setReloadRequired] = useState(false);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setDiscovery(undefined);
    setReloadRequired(false);
    setError("");
    getRecruiterDiscovery(controller.signal)
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        setDiscovery(data);
        setSelectedCv(data.cvId ?? "");
        setAgreed(false);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(person1Error(reason));
          setReloadRequired(true);
        }
      });
    return () => controller.abort();
  }, [reload]);

  const enabled = discovery?.state === "ENABLED";
  const availableCv = cvs.some((cv) => cv.id === selectedCv);
  const canSave = Boolean(discovery && !saving && !reloadRequired && !cvLoading && !cvError
    && hasFullName && availableCv && (enabled ? selectedCv !== discovery.cvId : agreed));

  async function save(cvId: string | null) {
    if (!discovery || saving || reloadRequired) return;
    setSaving(true);
    setNotice("");
    try {
      const { data } = await saveRecruiterDiscovery(discovery.version, cvId);
      setDiscovery(data);
      setSelectedCv(data.cvId ?? "");
      setAgreed(false);
      setNotice(data.state === "DISABLED" ? "Đã tắt quyền." : enabled ? "Đã cập nhật CV." : "Đã bật quyền.");
      setError("");
    } catch (reason) {
      if (reason instanceof ApiClientError && reason.code === "RECRUITER_DISCOVERY_VERSION_CONFLICT") {
        setReloadRequired(true);
        setError("Cài đặt vừa thay đổi ở nơi khác. Hãy tải lại trước khi lưu.");
      } else if (reason instanceof ApiClientError && reason.code === "RECRUITER_DISCOVERY_CV_NOT_AVAILABLE") {
        setError("CV này không còn khả dụng. Hãy chọn CV khác hoặc tải lại hồ sơ.");
      } else {
        setError(person1Error(reason));
      }
    } finally {
      setSaving(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSave) return save(selectedCv);
  }

  return (
    <section id="recruiter-discovery" className={`${styles.card} ${styles.discoveryCard}`} aria-labelledby="recruiter-discovery-heading">
      <div className={styles.discoveryHeading}>
        <span className={styles.discoveryIcon}><Eye size={18} aria-hidden="true" /></span>
        <h2 id="recruiter-discovery-heading">Quyền khám phá hồ sơ</h2>
        {discovery ? <StatusBadge tone={enabled ? "success" : "neutral"}>{enabled ? "Bật" : "Tắt"}</StatusBadge> : null}
      </div>
      {!discovery && !error ? <p role="status">Đang tải cài đặt…</p> : null}
      {discovery ? (
        <Form className={styles.discoveryForm} onSubmit={submit} aria-busy={saving}>
          {!hasFullName ? <p className={styles.muted}>Cập nhật họ tên để xuất hiện trong gợi ý.</p> : null}

          {!cvLoading && !cvError && cvs.length === 0 ? (
            <p className={styles.muted}>Bạn cần có CV hoạt động. <Link href="/candidate/profile/cvs">Đi đến Quản lý CV</Link></p>
          ) : null}
          <label className="field" htmlFor="recruiter-discovery-cv">
            CV dùng để gợi ý
            <select className="select" id="recruiter-discovery-cv" value={availableCv ? selectedCv : ""}
              onChange={(event) => { setSelectedCv(event.target.value); setNotice(""); }}
              disabled={saving || reloadRequired || cvLoading || cvError || cvs.length === 0} required>
              <option value="">{cvLoading ? "Đang tải CV…" : "Chọn một CV"}</option>
              {cvs.map((cv) => <option key={cv.id} value={cv.id}>{cv.title}{cv.isDefault ? " · Mặc định" : ""}</option>)}
            </select>
          </label>
          {enabled && !cvLoading && !cvError && !cvs.some((cv) => cv.id === discovery.cvId)
            ? <p className={styles.muted}>CV cũ không còn hoạt động. Hãy chọn CV khác.</p>
            : null}
          {!enabled ? <label className={styles.discoveryConsent}>
            <input type="checkbox" checked={agreed} disabled={saving || reloadRequired} onChange={(event) => setAgreed(event.target.checked)} />
            Tôi đồng ý chia sẻ họ tên, chức danh và kỹ năng trong gợi ý cho nhà tuyển dụng.
          </label> : null}
          <ErrorMessage kind="form">{cvError ? <>Chưa tải được danh sách CV. <Link href="/candidate/profile/cvs">Mở Quản lý CV</Link></> : null}</ErrorMessage>
          <ErrorMessage kind="form">{error || null}</ErrorMessage>
          <div className="btn-group">
            {!enabled || (availableCv && selectedCv !== discovery.cvId)
              ? <button className="btn btn-primary" type="submit" disabled={!canSave}>{enabled ? "Lưu CV" : "Bật quyền"}</button>
              : null}
            {enabled ? <button className="btn btn-outline" type="button" disabled={saving || reloadRequired} onClick={() => void save(null)}>Tắt quyền</button> : null}
          </div>
        </Form>
      ) : null}
      {saving ? <p role="status">Đang lưu cài đặt…</p> : null}
      {notice ? <InlineAlert variant="success"> {notice}</InlineAlert> : null}
      {!discovery ? <ErrorMessage kind="form">{error || null}</ErrorMessage> : null}
      {reloadRequired ? <button className="btn" type="button" onClick={() => setReload((value) => value + 1)}>Tải lại cài đặt</button> : null}
    </section>
  );
}

"use client";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Form } from "@/components/Form";
import { SkeletonTransition } from "@/components/SkeletonTransition";
import { DataRegion } from "@/components/DataRegion";

import { SearchInput } from "@/components/SearchInput";
import { ItemActionGroup } from "@/components/ItemActionGroup";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { Select } from "@/components/Select";

import { NavigationLink as Link } from "@/components/NavigationFeedback";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Download, EllipsisVertical, FileText, Files, LayoutGrid, List, Monitor, Plus, Upload, X } from "lucide-react";
import { EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { UploadProgress } from "../../../../components/UploadProgress";
import type { UploadStep } from "../../../../lib/signedFileUpload";
import { requestApi } from "../../../../lib/apiClient";
import { person1Error, person1FormError, uploadPersonalFile, validateCvPdf, type PersonalUploadCheckpoint, type CandidateCv } from "../../../../lib/person1Api";

import styles from "./CvLibrary.module.css";
import { InlineAlert } from "@/components/InlineAlert";
import { useFeedbackToast } from "@/components/FeedbackToastProvider";
import { FilePreviewDialog } from "@/components/FilePreviewDialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { getCvFileUrl, openCvFileTab } from "@/lib/cvFileAccess";

const filters = [["ALL", "Tất cả CV"], ["UPLOAD", "CV tải lên"], ["ONLINE", "CV trực tuyến"]] as const;
type CvFilter = (typeof filters)[number][0];

export default function CvsPage() {
  const [cvs, setCvs] = useState<CandidateCv[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [uploadError, setUploadError] = useState("");
  const feedback = useFeedbackToast();
  const [reload, setReload] = useState(0);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploaded, setUploaded] = useState<string | null>(null);
  const checkpoint = useRef<PersonalUploadCheckpoint | null>(null);
  const [uploadStep, setUploadStep] = useState<UploadStep | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [rename, setRename] = useState<CandidateCv | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [filter, setFilter] = useState<CvFilter>("ALL");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("recent");
  const [listView, setListView] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [draftPreviewOpen, setDraftPreviewOpen] = useState(false);
  const [draftPreviewUrl, setDraftPreviewUrl] = useState("");
  const uploadName = useRef<HTMLInputElement>(null);
  const renameForm = useRef<HTMLFormElement>(null);
  const validationSequence = useRef(0);
  const [fileChecking, setFileChecking] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [previewCv, setPreviewCv] = useState<CandidateCv | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");

  function showUpload(focus = true) {
    setUploadError("");
    setUploadOpen(true);
    if (focus) requestAnimationFrame(() => uploadName.current?.focus({ preventScroll: true }));
  }

  useEffect(() => {
    function openLinkedUpload() {
      if (window.location.hash === "#upload-cv") showUpload(false);
    }
    openLinkedUpload();
    window.addEventListener("hashchange", openLinkedUpload);
    return () => window.removeEventListener("hashchange", openLinkedUpload);
  }, []);
  useEffect(() => {
    if (rename) renameForm.current?.querySelector("input")?.focus();
  }, [rename]);
  useEffect(() => {
    if (!file) { setDraftPreviewUrl(""); setDraftPreviewOpen(false); return; }
    const url = URL.createObjectURL(file);
    setDraftPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function clearFile() {
    validationSequence.current++;
    setFile(null);
    setUploaded(null);
    checkpoint.current = null;
    setUploadError("");
    if (fileInput.current) fileInput.current.value = "";
    requestAnimationFrame(() => document.getElementById("candidate-cv-dropzone")?.focus({ preventScroll: true }));
  }

  async function selectFile(next?: File) {
    if (pending || loading || !!loadError || cvs.length >= 5 || !next) return;
    const sequence = ++validationSequence.current;
    setFile(null);
    setUploaded(null);
    checkpoint.current = null;
    if (fileInput.current) fileInput.current.value = "";
    setUploadError("");
    setFileChecking(true);
    try {
      await validateCvPdf(next);
      if (sequence === validationSequence.current) setFile(next);
    } catch (cause) {
      if (sequence === validationSequence.current) setUploadError(person1Error(cause));
    } finally {
      if (sequence === validationSequence.current) setFileChecking(false);
    }
  }

  async function openPreview(cv: CandidateCv) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const url = await getCvFileUrl("candidate", cv.id);
      setPreviewUrl(url);
      setPreviewCv(cv);
    } catch (reason) { setError(person1Error(reason)); }
    finally { setPending(false); }
  }

  async function previewInTab(cv: CandidateCv) {
    if (pending) return;
    setPending(true); setError("");
    try { await openCvFileTab("candidate", cv.id); }
    catch (reason) { setError(person1Error(reason)); }
    finally { setPending(false); }
  }

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    setUploadError("");
    requestApi<CandidateCv[]>("/api/profile/cvs", {
      privateData: true,
      signal: controller.signal,
    })
      .then((r) => { if (!controller.signal.aborted) { setCvs(r.data); setLoading(false); } })
      .catch((e) => {
        if (!controller.signal.aborted) setLoadError(person1Error(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [reload]);
  async function upload(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formIssue = person1FormError(e.currentTarget);
    if (formIssue) { setUploadError(formIssue); return; }
    if (pending || fileChecking || !file) return;
    setPending(true);


    try {
      const fileId = uploaded ?? await uploadPersonalFile(file, "CV", undefined, {
        checkpoint: checkpoint.current,
        onCheckpoint: value => { checkpoint.current = value; },
        onStep: setUploadStep,
      });
      setUploaded(fileId);
      setUploadStep("saving");
      await requestApi("/api/profile/cvs", {
        method: "POST",
        privateData: true,
        body: { title: title.trim(), fileId },
      });
      setFile(null);
      setUploaded(null);
      checkpoint.current = null;
      if (fileInput.current) fileInput.current.value = "";
      setTitle("");
      setQuery("");
      setFilter("ALL");
      feedback({ message: "Đã lưu CV.", tone: "success" });
      setUploadOpen(false);
      setReload((n) => n + 1);

      setUploadError("");
    } catch (e) {
      setUploadError(person1Error(e));
    } finally {
      setPending(false);
      setUploadStep(null);
    }
  }
  async function mutate(
    cv: CandidateCv,
    kind: "rename" | "default" | "delete",
    beforeCommit?: () => Promise<void>,
  ) {
    if (pending) return false;
    setPending(true);
    setError("");

    try {
      const result = await requestApi<{ deletionMode?: string }>(
        `/api/profile/cvs/${cv.id}${kind === "default" ? "/default" : ""}`,
        {
          method: kind === "delete" ? "DELETE" : "PATCH",
          privateData: true,
          body: {
            expectedAggregateVersion: cv.aggregateVersion,
            ...(kind === "rename" ? { title: newTitle.trim() } : {}),
          },
        },
      );
      if (kind === "delete") await beforeCommit?.();
      feedback({
        message:
          result.data.deletionMode === "PENDING"
            ? "CV đã được ẩn và đang chờ kiểm tra tham chiếu ứng tuyển."
            : kind === "delete"
              ? "Đã xóa CV."
              : kind === "default"
                ? "Đã đặt làm CV mặc định."
                : "Đã cập nhật CV.",
        tone: "success",
      });
      setRename(null);
      setReload((n) => n + 1);
    } catch (e) {
      setError(person1Error(e));
      return false;
    } finally {
      setPending(false);
    }
  }
  async function download(cv: CandidateCv) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      const r = await requestApi<{ url: string }>(
        `/api/profile/cvs/${cv.id}/download-url`,
        { method: "POST", privateData: true },
      );
      const url = new URL(r.data.url);
      if (url.protocol !== "https:")
        throw new Error("Liên kết tải không hợp lệ.");
      const link = document.createElement("a");
      link.href = url.href;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.click();
    } catch (e) {
      setError(person1Error(e));
    } finally {
      setPending(false);
    }
  }
  const uploadLocked = pending || loading || !!loadError || cvs.length >= 5;
  const uploadedCount = cvs.filter(cv => cv.type === "UPLOAD").length;
  const normalizedQuery = query.trim().toLocaleLowerCase("vi-VN");
  const visibleCvs = cvs.filter(cv => (filter === "ALL" || filter === cv.type) && cv.title.toLocaleLowerCase("vi-VN").includes(normalizedQuery));
  visibleCvs.sort((left, right) => sort === "name" ? left.title.localeCompare(right.title, "vi-VN") :
    Date.parse(right.updatedAt ?? right.createdAt) - Date.parse(left.updatedAt ?? left.createdAt));
  return (
    <main className={styles.page}>
      <PageHeader title="Quản lý CV" description="Quản lý và lựa chọn CV phù hợp cho từng cơ hội nghề nghiệp."
        action={<div className="btn-group">
          <button className="btn" type="button" aria-controls="upload-cv" onClick={() => showUpload()}><Upload size={17} aria-hidden="true" /> Tải CV lên</button>
          <Link className="btn btn-primary" href="/candidate/profile/cvs/builder"><Plus size={17} aria-hidden="true" /> Tạo CV mới</Link>
        </div>} />

      <section className={styles.metrics} aria-label="Thống kê CV">
        {[
          { label: "Tổng số CV", value: cvs.length, Icon: Files, tone: "all" },
          { label: "CV đã tải lên", value: uploadedCount, Icon: Upload, tone: "upload" },
          { label: "CV tạo trực tuyến", value: cvs.length - uploadedCount, Icon: Monitor, tone: "online" },
        ].map(({ label, value, Icon, tone }) => (
          <div data-motion-item className={styles.metric} data-tone={tone} key={label}>
            <div><span>{label}</span><strong>{loading || loadError ? "—" : value}</strong></div>
            <span className={styles.metricIcon}><Icon size={21} aria-hidden="true" /></span>
          </div>
        ))}
      </section>

      <Dialog open={uploadOpen} onOpenChange={open => { if (!pending) setUploadOpen(open); }}>
      <DialogContent id="upload-cv" className={`${styles.dialog} file-preview-motion`} overlayClassName="chat-attachment-dialog-overlay" closeLabel="Đóng cửa sổ tải CV" closeDisabled={pending}>
        <div className={styles.dialogHeader}>
          <div><DialogTitle>Tải CV lên</DialogTitle><DialogDescription className={styles.muted}>Lưu CV PDF để dùng khi ứng tuyển.</DialogDescription></div>
        </div>
        <Form className="form-stack" noValidate onSubmit={upload}>
        <fieldset
          disabled={uploadLocked}
          className="form-grid person1-fieldset"
        >
          <label className="field">
            Tên CV
            <input
              className="input"
              ref={uploadName}
              value={title}
              maxLength={160}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <input id="candidate-cv-file" type="file" ref={fileInput} hidden accept="application/pdf,.pdf" disabled={uploadLocked || fileChecking}
            onChange={event => void selectFile(event.target.files?.[0])} />
          {!file ? <button id="candidate-cv-dropzone" type="button" className={`field ${styles.dropzone}`} data-dragging={dragging}
            aria-label="Chọn CV PDF" disabled={uploadLocked || fileChecking} onClick={() => fileInput.current?.click()}
            onDragOver={event => { event.preventDefault(); if (!uploadLocked && !fileChecking) setDragging(true); }}
            onDragLeave={event => { if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDragging(false); }}
            onDrop={event => {
              event.preventDefault(); setDragging(false);
              if (!uploadLocked && !fileChecking) void selectFile(event.dataTransfer.files[0]);
            }}>
            <Upload size={26} aria-hidden="true" />
            <strong>Kéo thả CV vào đây hoặc bấm để chọn tệp</strong>
            <span className={styles.dropzoneHint}>Tệp PDF, tối đa 5 MB</span>
          </button> : <div className={styles.filePill}>
            <button type="button" className={styles.filePreview} title={file.name} aria-label={`Xem trước ${file.name}`} disabled={!draftPreviewUrl} onClick={() => setDraftPreviewOpen(true)}>
              <FileText size={18} aria-hidden="true" /><span className={styles.fileName}>{file.name}</span>
            </button>
            <button type="button" className={styles.fileRemove} aria-label="Bỏ tệp CV" disabled={uploadLocked || fileChecking} onClick={clearFile}><X size={16} aria-hidden="true" /></button>
          </div>}
          <ErrorMessage kind="form">{uploadError ? <>{uploadError}</> : null}</ErrorMessage>
          <div className="btn-group span-2"><button className="btn" type="button" onClick={() => setUploadOpen(false)}>Hủy</button>
            <button className="btn btn-primary" disabled={!file || fileChecking}>{pending ? "Đang lưu…" : "Tải lên và lưu CV"}</button></div>
        </fieldset>
        <UploadProgress step={uploadStep} />
        {fileChecking ? <p className={styles.muted} role="status">Đang kiểm tra tệp…</p> : null}


        {cvs.length >= 5 ? (
          <InlineAlert variant="warning">
            Bạn đã có 5 CV. Xóa bớt trước khi thêm mới.
          </InlineAlert>
        ) : null}
        </Form>
      </DialogContent>
      <FilePreviewDialog open={draftPreviewOpen} onOpenChange={setDraftPreviewOpen} title={file?.name ?? "CV PDF"} src={draftPreviewUrl} frameTitle="PDF: CV đã chọn" closeLabel="Đóng xem trước CV" />
      </Dialog>

      <SegmentedTabs className={`${styles.tabs} sliding-tabs-host`} aria-label="Loại CV" as="nav" activeKey={filter}>

        {filters.map(([key, label]) => <button type="button" key={key} aria-pressed={filter === key}
          onClick={() => setFilter(key)}>{label}{key === "ALL" && !loading && !loadError ? ` (${cvs.length})` : ""}</button>)}
      </SegmentedTabs>

      <section className={`${styles.toolbar} filter-bar`} aria-label="Tìm và sắp xếp CV">
        <SearchInput className={styles.search} surface="white" type="search" aria-label="Tìm kiếm CV" placeholder="Tìm kiếm CV…" value={query} onChange={event => setQuery(event.target.value)} />
        <div className={styles.viewControls}>
          <Select className="select" aria-label="Sắp xếp CV" value={sort} onChange={event => setSort(event.target.value)}>
            <option value="recent">Cập nhật mới nhất</option><option value="name">Tên CV A–Z</option>
          </Select>
          <SegmentedTabs activeKey={listView ? "list" : "grid"} className={`${styles.viewToggle} segmented-control`} role="group" aria-label="Bố cục thư viện CV">
            <button type="button" aria-label="Dạng lưới" title="Dạng lưới" aria-pressed={!listView} onClick={() => setListView(false)}><LayoutGrid size={17} aria-hidden="true" /></button>
            <button type="button" aria-label="Dạng danh sách" title="Dạng danh sách" aria-pressed={listView} onClick={() => setListView(true)}><List size={17} aria-hidden="true" /></button>
          </SegmentedTabs>
        </div>
      </section>
      {loadError ? <ErrorState variant={cvs.length ? "inline-error" : "error"} message={loadError} onRetry={() => setReload(n => n + 1)} /> : null}

      <ErrorMessage kind="form">{error && !rename && !previewCv ? <>{error}</> : null}</ErrorMessage>
      <SkeletonTransition loading={loading && !cvs.length} skeleton={<LoadingState label="Đang tải CV…" />}>{(!loadError || cvs.length > 0) && (visibleCvs.length ? (
        <DataRegion as="section" loading={loading} className={`${listView ? styles.list : styles.grid} tab-panel-motion `} aria-label="Danh sách CV">
          {visibleCvs.map(cv => {
            const date = new Date(cv.updatedAt ?? cv.createdAt);
            return <article className={styles.card} key={cv.id} data-type={cv.type}>
              <div className={styles.cover}>
                {cv.isDefault ? <span className={styles.defaultBadge}>Mặc định</span> : null}
                <div className={styles.paper} aria-hidden="true"><span /><FileText size={30} /><i /><i /><i /><i /></div>
              </div>
              <div className={styles.cardBody}>
                <div className={styles.cardHeader}>
                  <div>
                    <h2>{cv.title}</h2>
                    <p className={styles.muted}>{cv.type === "ONLINE" ? "CV trực tuyến" : "Tệp PDF"}</p>
                    {Number.isFinite(date.getTime()) ? <p className={styles.date}>{cv.updatedAt ? "Cập nhật" : "Ngày tạo"}: {date.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</p> : null}
                  </div>
                  <ItemActionGroup deleteDescription="CV đã dùng ứng tuyển vẫn được giữ lại trong hồ sơ ứng tuyển." label={cv.title} disabled={pending} editHref={cv.type === "ONLINE" ? `/candidate/profile/cvs/builder?id=${encodeURIComponent(cv.id)}` : undefined} onEdit={() => { setError(""); setRename(cv); setNewTitle(cv.title); }} onDelete={beforeCommit => mutate(cv, "delete", beforeCommit)} />
                  {(cv.type === "ONLINE" || !cv.isDefault) && <DropdownMenu.Root modal={false}>
                    <DropdownMenu.Trigger asChild>
                      <button className={styles.menuTrigger} type="button" disabled={pending} aria-label={`Thao tác với ${cv.title}`} title="Thao tác CV"><EllipsisVertical size={20} aria-hidden="true" /></button>
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Portal>
                      <DropdownMenu.Content className={styles.menu} align="end" sideOffset={6}>
                        {cv.type === "ONLINE" && <DropdownMenu.Item className={styles.menuItem} onSelect={() => { setError(""); setRename(cv); setNewTitle(cv.title); }}>Đổi tên</DropdownMenu.Item>}
                        {cv.type === "ONLINE" ? <DropdownMenu.Item className={styles.menuItem} onSelect={() => void openPreview(cv)}>Xem CV</DropdownMenu.Item> : null}
                        {!cv.isDefault ? <DropdownMenu.Item className={styles.menuItem} onSelect={() => void mutate(cv, "default")}>Đặt mặc định</DropdownMenu.Item> : null}
                      </DropdownMenu.Content>
                    </DropdownMenu.Portal>
                  </DropdownMenu.Root>}
                </div>
                <div className={styles.cardActions}>
                  <button className="btn btn-secondary" type="button" disabled={pending} onClick={() => void openPreview(cv)}>Xem CV</button>
                  <button className="btn" type="button" disabled={pending} onClick={() => void download(cv)}><Download size={15} aria-hidden="true" /> Tải xuống</button>
                </div>
              </div>
            </article>;
          })}
        </DataRegion>
      ) : (
        <section className={`card ${styles.empty}`}>
          {cvs.length ? <><EmptyState title="Không tìm thấy CV phù hợp" description="Thử đổi từ khóa hoặc chọn loại CV khác." />
            <button className="btn" type="button" onClick={() => { setFilter("ALL"); setQuery(""); }}>Xóa bộ lọc</button></> :
            <><div className={styles.emptyArt} aria-hidden="true"><FileText size={33} /><Plus size={16} /></div>
              <h2>Chưa có CV</h2><p className={styles.muted}>Tải bản PDF của bạn hoặc chọn mẫu để tạo CV đầu tiên.</p>
              <div className="btn-group"><button className="btn" type="button" onClick={() => showUpload()}>Tải CV đầu tiên</button><Link className="btn btn-primary" href="/candidate/profile/cvs/builder">Chọn mẫu CV</Link></div></>}
        </section>
      ))}</SkeletonTransition>
      <FilePreviewDialog open={!!previewCv} onOpenChange={open => { if (!open) { setPreviewCv(null); setError(""); } }}
        title={previewCv?.title ?? "CV"} src={previewUrl}
        frameTitle={previewCv ? `PDF: ${previewCv.title}` : "PDF"} closeLabel="Đóng xem trước CV"
        footer={previewCv ? <div><div className="btn-group">
            <button className="btn" type="button" disabled={pending} onClick={() => void previewInTab(previewCv)}>Mở PDF trong tab mới</button>
            <button className="btn" type="button" disabled={pending} onClick={() => void download(previewCv)}><Download size={16} aria-hidden="true" /> Tải xuống</button>
          </div>

          <ErrorMessage kind="form">{error || null}</ErrorMessage></div> : null} />
      {rename ? (
        <Form
          ref={renameForm}
          className="card form-stack"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const formIssue = person1FormError(e.currentTarget);
            if (formIssue) { setError(formIssue); return; }
            return mutate(rename, "rename");
          }}
        >
          <h2>Đổi tên CV</h2>
          <label className="field">
            Tên mới
            <input
              className="input"
              autoFocus
              required
              maxLength={160}
              disabled={pending}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
            />
          </label>

          <ErrorMessage kind="form">{error ? <>{error}</> : null}</ErrorMessage>
          <div className="btn-group">
            <button className="btn btn-primary" disabled={pending}>
              Lưu tên
            </button>
            <button
              className="btn"
              type="button"
              disabled={pending}
              onClick={() => { setRename(null); setError(""); }}
            >
              Hủy
            </button>
          </div>
        </Form>
      ) : null}

    </main>
  );
}

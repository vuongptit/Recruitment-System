"use client";
import { Form } from "@/components/Form";
import { ErrorMessage } from "@/components/ErrorMessage";
import { SearchInput } from "@/components/SearchInput";
import { useState, type FormEvent } from "react";
import { Search } from "lucide-react";
import { LocationPicker } from "./LocationPicker";
import styles from "./Discovery.module.css";
import { useCurrentAccount } from "@/components/SessionGate";
import { useAuthNavigation } from "@/components/NavigationFeedback";
import { publicJobSearchPath } from "@/lib/portalRoutes";

export function HomeJobSearch({ value, onChange, onSubmit, errors }: { value?: { q: string; location: string }; onChange?: (field: "q" | "location", value: string) => void; onSubmit?: (event: FormEvent<HTMLFormElement>) => void; errors?: { q?: string; location?: string } } = {}) {
  const account = useCurrentAccount();
  const { navigate } = useAuthNavigation();
  const action = publicJobSearchPath(account?.role);
  const [localLocation, setLocalLocation] = useState("");
  const [localQuery, setLocalQuery] = useState("");
  const location = value?.location ?? localLocation;
  const query = value?.q ?? localQuery;
  const setLocation = (next: string) => onChange ? onChange("location", next) : setLocalLocation(next);
  const setQuery = (next: string) => onChange ? onChange("q", next) : setLocalQuery(next);
  function submit(event: FormEvent<HTMLFormElement>) {
    if (onSubmit) { onSubmit(event); return; }
    if (!navigate) return;
    event.preventDefault();
    const params = new URLSearchParams();
    new FormData(event.currentTarget).forEach((value, key) => { if (typeof value === "string") params.set(key, value); });
    navigate(`${action}?${params}`);
  }
  const keyword = <SearchInput className={styles.searchField} surface="white" id="home-job-keyword" name="q" value={query} onChange={event => setQuery(event.target.value)} placeholder="Vị trí tuyển dụng, tên công ty" maxLength={200} aria-label="Vị trí hoặc kỹ năng" aria-invalid={!!errors?.q} aria-describedby={errors?.q ? "q-error" : undefined} />;
  const locationControl = <LocationPicker value={location} onChange={setLocation} id="home-job-location" invalid={!!errors?.location} describedBy={errors?.location ? "location-error" : undefined} />;
  return <Form action={action} onSubmit={submit} className={`${styles.searchBar} ${styles.homeSearch} shared-job-search`} data-validation={!!errors || undefined} role="search" aria-label="Tìm kiếm việc làm">
    <div className={styles.searchControl} data-search-field="keyword">{keyword}<ErrorMessage kind="field" id="q-error" hidden={!errors}>{errors?.q || null}</ErrorMessage></div>
    <div className={styles.searchControl} data-search-field="location">{locationControl}<ErrorMessage kind="field" id="location-error" hidden={!errors}>{errors?.location || null}</ErrorMessage></div>
    <button className="btn btn-primary" type="submit"><Search size={18} aria-hidden="true" />Tìm kiếm</button>
    <input type="hidden" name="search" value="1" />
  </Form>;
}

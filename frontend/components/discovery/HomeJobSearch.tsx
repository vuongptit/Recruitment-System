"use client";
import { SearchInput } from "@/components/SearchInput";
import { useState, type FormEvent } from "react";
import { ListFilter, Search } from "lucide-react";
import { Select } from "@/components/Select";
import { LocationPicker } from "./LocationPicker";
import styles from "./Discovery.module.css";
import { useCurrentAccount } from "@/components/SessionGate";
import { useAuthNavigation } from "@/components/NavigationFeedback";
import { publicJobSearchPath } from "@/lib/portalRoutes";

const categories = [
  ["Developer", "Công nghệ thông tin"],
  ["Marketing", "Kinh doanh & Tiếp thị"],
  ["Designer", "Thiết kế & Sáng tạo"],
  ["Chăm sóc khách hàng", "Chăm sóc khách hàng"],
] as const;

export function HomeJobSearch({ value, onChange, onSubmit }: { value?: { q: string; location: string }; onChange?: (field: "q" | "location", value: string) => void; onSubmit?: (event: FormEvent<HTMLFormElement>) => void } = {}) {
  const account = useCurrentAccount();
  const { navigate } = useAuthNavigation();
  const action = publicJobSearchPath(account?.role);
  const [localLocation, setLocalLocation] = useState("");
  const [localQuery, setLocalQuery] = useState("");
  const location = value?.location ?? localLocation;
  const query = value?.q ?? localQuery;
  const setLocation = (next: string) => onChange ? onChange("location", next) : setLocalLocation(next);
  const setQuery = (next: string) => onChange ? onChange("q", next) : setLocalQuery(next);
  const [category, setCategory] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    if (onSubmit) { onSubmit(event); return; }
    if (!navigate) return;
    event.preventDefault();
    const params = new URLSearchParams();
    new FormData(event.currentTarget).forEach((value, key) => { if (typeof value === "string") params.set(key, value); });
    navigate(`${action}?${params}`);
  }
  return <form action={action} onSubmit={submit} className={`${styles.searchBar} ${styles.homeSearch} shared-job-search`} role="search" aria-label="Tìm kiếm việc làm">
    <div className={styles.categorySelect}>
      <ListFilter size={17} aria-hidden="true" />
      <span className="sr-only">Danh mục nghề</span>
      <Select aria-label="Danh mục nghề" value={category} onChange={event => { const value = event.target.value; setCategory(value); if (value) setQuery(value); }}>
        <option value="">Danh mục Nghề</option>
        {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </Select>
    </div>
    <SearchInput className={styles.searchField} surface="white" id="home-job-keyword" name="q" value={query} onChange={event => { setCategory(""); setQuery(event.target.value); }} placeholder="Vị trí tuyển dụng, tên công ty" maxLength={200} aria-label="Vị trí hoặc kỹ năng" />
    <LocationPicker value={location} onChange={setLocation} id="home-job-location" />
    <button className="btn btn-primary" type="submit"><Search size={18} aria-hidden="true" />Tìm kiếm</button>
    <input type="hidden" name="search" value="1" />
  </form>;
}

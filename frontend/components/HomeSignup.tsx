"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useCurrentAccount } from "./SessionGate";

export function HomeSignup() {
  const account = useCurrentAccount();

  if (account !== null) return null;

  return (
    <section className="home-signup">
      <div>
        <span className="eyebrow">CƠ HỘI ĐẾN KHI BẠN SẴN SÀNG</span>
        <h2>Bắt đầu từ hồ sơ của bạn.</h2>
        <p>Tạo tài khoản để lưu việc yêu thích và theo dõi từng bước ứng tuyển.</p>
      </div>
      <Link className="btn btn-primary" href="/register">
        Tạo tài khoản miễn phí <ArrowRight size={18} aria-hidden="true" />
      </Link>
    </section>
  );
}

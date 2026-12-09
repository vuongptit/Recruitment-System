import { CompanyInvitationAcceptance } from "@/components/CompanyInvitationAcceptance";
import { PageHeader } from "@/components/ui";

export default function InvitationAcceptPage() {
  return (
    <main className="invitation-accept-page">
      <PageHeader
        eyebrow="THÀNH VIÊN DOANH NGHIỆP"
        title="Nhận lời mời tham gia công ty"
        description="Nhập mã lời mời để tham gia đội ngũ tuyển dụng."
      />
      <CompanyInvitationAcceptance />
    </main>
  );
}

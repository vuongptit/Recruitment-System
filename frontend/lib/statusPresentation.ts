export const statusGroups = {
 intake: { background: '#E0F2FE', color: '#075985', dot: '#0284C7' },
 processing: { background: '#FEF3C7', color: '#92400E', dot: '#D97706' },
 appointment: { background: '#EDE9FE', color: '#5B21B6', dot: '#7C3AED' },
 offer: { background: '#CCFBF1', color: '#115E59', dot: '#0D9488' },
 success: { background: '#DCFCE7', color: '#166534', dot: '#16A34A' },
 danger: { background: '#FEE2E2', color: '#991B1B', dot: '#DC2626' },
 neutral: { background: '#E2E8F0', color: '#334155', dot: '#64748B' },
} as const;
export type StatusGroup = keyof typeof statusGroups;
const codes: Record<string, StatusGroup> = {
 APPLIED: 'intake', NEW: 'intake', CREATED: 'intake', REVIEWING: 'processing', PENDING: 'processing', PENDING_APPROVAL: 'processing', SCHEDULED: 'processing', PENDING_CANDIDATE_RESPONSE: 'processing',
 INTERVIEW: 'appointment', CONFIRMED: 'appointment', UPCOMING: 'appointment', IN_PROGRESS: 'appointment', OFFER: 'offer', SENT: 'offer',
 HIRED: 'success', APPROVED: 'success', VERIFIED: 'success', PUBLISHED: 'success', ACCEPTED: 'success',
 REJECTED: 'danger', DECLINED: 'danger', SUSPENDED: 'danger', REPORTED: 'danger', EXPIRED: 'danger',
 WITHDRAWN: 'neutral', CLOSED: 'neutral', COMPLETED: 'neutral', CANCELLED: 'neutral', DRAFT: 'neutral', HIDDEN: 'neutral', NO_SHOW: 'neutral',
};
const labels: Record<string, StatusGroup> = {
 'da ung tuyen': 'intake', 'moi tao': 'intake', 'tin moi': 'intake',
 'dang xem xet': 'processing', 'cho duyet': 'processing', 'cho xac minh': 'processing', 'cho ung vien xac nhan': 'processing', 'cho phan hoi': 'processing',
 'phong van': 'appointment', 'sap dien ra': 'appointment', 'dang trao doi': 'appointment', 'da xac nhan': 'appointment',
 'thu moi nhan viec': 'offer', 'da gui de nghi': 'offer', 'da gui': 'offer',
 'da nhan viec': 'success', 'da duyet': 'success', 'da xac minh': 'success', 'dang hien thi': 'success', 'dang tuyen': 'success', 'da chap nhan': 'success',
 'da tu choi': 'danger', 'tu choi': 'danger', 'dinh chi': 'danger', 'bi bao cao': 'danger', 'het han': 'danger', 'da go': 'danger',
 'da rut ho so': 'neutral', 'da ket thuc': 'neutral', 'ban nhap': 'neutral', 'an': 'neutral', 'da dong': 'neutral', 'da huy': 'neutral', 'da hoan thanh': 'neutral',
};
export function getStatusPresentation(status?: string, label?: string, tone = 'neutral') {
 const normalized = label?.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd').replace(/\u0110/g, 'D').trim().toLowerCase();
 const fallback: Record<string, StatusGroup> = { info: 'intake', warning: 'processing', warn: 'processing', success: 'success', danger: 'danger', neutral: 'neutral', muted: 'neutral' };
 const group = (status && codes[status.toUpperCase()]) || (normalized && labels[normalized]) || fallback[tone] || 'neutral';
 return { group, ...statusGroups[group] };
}

export function ChatSkeleton({ list = false }: { list?: boolean }) {
 return <div className={list ? 'chat-list-skeleton' : 'chat-bubble-skeleton'} role="status" aria-label="Đang tải tin nhắn">
  {Array.from({length: list ? 3 : 4}, (_, i) => <div key={i} className={list ? 'chat-list-skeleton-row' : 'chat-skeleton-row'} data-outgoing={!list && i % 2 === 1 || undefined} aria-hidden="true">
   {(list || i % 2 === 0) && <span className="chat-skeleton-avatar skeleton-line" />}
   <div className="chat-skeleton-copy"><span className="skeleton-line chat-skeleton-bubble" /><span className="skeleton-line chat-skeleton-time" /></div>
  </div>)}
 </div>;
}
export function MessagesSkeleton() {
 return <main className="messages-loading-shell" aria-busy="true"><div className="messages-workspace messages-route-skeleton">
  <section className="messages-sidebar"><div className="chat-skeleton-header"><span className="skeleton-line" /></div><div className="chat-skeleton-search"><span className="skeleton-line" /></div><ChatSkeleton list /></section>
  <section className="messages-thread"><div className="chat-thread-header chat-skeleton-header"><span className="chat-skeleton-avatar skeleton-line" /><span className="skeleton-line" /></div><div className="chat-message-stream"><ChatSkeleton /></div><div className="chat-composer chat-skeleton-composer"><span className="skeleton-line" /></div></section>
  <aside className="chat-context-panel"><span className="skeleton-line" /><span className="skeleton-line" /></aside>
 </div></main>;
}

export function TableSkeletonRows({ columns, rows = 4 }: { columns: number; rows?: number }) {
 return <>{Array.from({ length: rows }, (_, row) => <tr key={row} className="table-skeleton-row" aria-hidden="true">{Array.from({ length: columns }, (_, col) => <td key={col}>{col === 0 ? <div className="table-skeleton-identity"><span className="data-skeleton-icon" /><div><span className="skeleton-line" /><span className="skeleton-line short" /></div></div> : <span className="skeleton-line short" />}</td>)}</tr>)}</>;
}

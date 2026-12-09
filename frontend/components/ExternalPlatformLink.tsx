import type { AnchorHTMLAttributes } from 'react';
import { Globe, ArrowUpRight } from 'lucide-react';
const paths = {
 github: 'M12 .297C5.37.297 0 5.67 0 12.297c0 5.303 3.438 9.8 8.205 11.387.6.113.82-.258.82-.577v-2.234c-3.338.726-4.043-1.416-4.043-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.09-.745.083-.73.083-.73 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.108-.775.418-1.305.762-1.605-2.665-.303-5.467-1.334-5.467-5.93 0-1.31.469-2.381 1.236-3.221-.124-.303-.535-1.523.117-3.176 0 0 1.008-.323 3.301 1.23a11.52 11.52 0 0 1 6.006 0c2.291-1.553 3.297-1.23 3.297-1.23.653 1.653.242 2.873.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.61-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.216.694.825.576C20.565 22.092 24 17.595 24 12.297c0-6.627-5.373-12-12-12',
 linkedin: 'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.049c.476-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 1 1 0-4.124 2.062 2.062 0 0 1 0 4.124zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0z',
 facebook: 'M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073c0 6.026 4.388 11.021 10.125 11.927v-8.437H7.078v-3.49h3.047V9.413c0-3.025 1.792-4.697 4.533-4.697 1.313 0 2.686.236 2.686.236v2.973h-1.513c-1.491 0-1.956.931-1.956 1.887v2.261h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.099 24 12.073z',
};
export function ExternalPlatformLink({ href = '', children, className = '', ...props }: AnchorHTMLAttributes<HTMLAnchorElement>) {
 let host = ''; let safeHref: string | undefined;
 try { const url = new URL(href, 'https://careerhub.invalid'); if (['http:', 'https:'].includes(url.protocol)) { safeHref = href; host = url.hostname.toLowerCase().replace(/^www\./, ''); } } catch {}
 const is = (domain: string) => host === domain || host.endsWith('.' + domain);
 const platform = is('github.com') ? 'github' : is('linkedin.com') ? 'linkedin' : is('facebook.com') ? 'facebook' : null;
 const color = platform === 'github' ? '#181717' : platform === 'linkedin' ? '#0A66C2' : platform === 'facebook' ? '#1877F2' : '#15803D';
 return <a {...props} href={safeHref} target="_blank" rel="noopener noreferrer" className={'external-platform-link ' + className}>{platform ? <svg width="16" height="16" viewBox="0 0 24 24" fill={color} aria-hidden="true"><path d={paths[platform]} /></svg> : <Globe size={16} aria-hidden="true" style={{ color }} />}<span className="external-platform-label">{children || host || 'Website'}</span><ArrowUpRight className="external-platform-arrow" size={14} aria-hidden="true" /></a>;
}

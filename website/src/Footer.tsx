import { Link } from 'react-router';
import { cx } from './ui';

const links = [['/about', 'About'], ['/contact', 'Contact'], ['/privacy-policy', 'Privacy'], ['/terms', 'Terms'], ['/refund-policy', 'Refunds'], ['/delivery-policy', 'Delivery'], ['/copyright', 'Copyright'], ['/cookies', 'Cookies'], ['/delete-account', 'Delete account']] as const;
export const Footer = ({ className }: { className?: string }) => (
  <footer className={cx('border-t border-line py-8 text-sm text-muted', className)}>
    <nav aria-label="Company and policies"><ul className="flex flex-wrap gap-x-5">{links.map(([to, label]) => <li key={to}><Link to={to} className="inline-flex min-h-11 items-center underline hover:text-text">{label}</Link></li>)}</ul></nav>
    <p className="mt-3">© {new Date().getFullYear()} KVKM SOLUTIONS PVT LTD</p>
  </footer>
);

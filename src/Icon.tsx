type Name = 'overview' | 'shipments' | 'orders' | 'users' | 'solar' | 'batteries' | 'equipment' | 'search' | 'plus' | 'arrow' | 'logout' | 'language' | 'download' | 'upload' | 'check' | 'alert' | 'moon' | 'sun';
const paths: Record<Name, React.ReactNode> = {
  overview: <><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></>,
  shipments: <><path d="m3 15 2 5h14l2-5-9-4-9 4Z M7 13V6h10v7 M9 6V3h6v3 M3 21c2 1 4 1 6 0 2 1 4 1 6 0 2 1 4 1 6 0"/></>,
  orders: <><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2 M9 10h6 M9 14h6 M9 18h3"/></>,
  users: <><circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3 M16 5a3 3 0 0 1 0 6 M21 21v-3a6 6 0 0 0-3-5"/></>,
  solar: <><path d="M4 12h16l2 9H2l2-9Z M8 12l-1 9 M16 12l1 9 M3 17h18 M12 2v2 M5 5l2 2 M19 5l-2 2"/><path d="M9 9a3 3 0 0 1 6 0"/></>,
  batteries: <><rect x="4" y="6" width="16" height="15" rx="2"/><path d="M8 6V3h8v3 M8 12h3 M9.5 10.5v3 M14 12h3"/></>,
  equipment: <><path d="M3 14h12v6H3z M7 14V6h7l3 8 M5 6h9 M20 3v17h3 M14 10h3"/><circle cx="6" cy="20" r="2"/><circle cx="14" cy="20" r="2"/></>,
  search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>,
  plus: <path d="M12 5v14 M5 12h14"/>, arrow: <path d="M4 12h16 m-6-6 6 6-6 6"/>,
  logout: <><path d="M10 4H4v16h6 M10 12h11 m-5-5 5 5-5 5"/></>,
  language: <><circle cx="12" cy="12" r="9"/><path d="M3 12h18 M12 3a18 18 0 0 1 0 18 18 18 0 0 1 0-18Z"/></>,
  download: <path d="M12 3v12 m-5-5 5 5 5-5 M4 16v5h16v-5"/>,
  upload: <path d="M12 16V4 m-5 5 5-5 5 5 M4 16v5h16v-5"/>,
  check: <path d="m5 12 4 4L19 6"/>, alert: <><path d="M12 3 2 21h20L12 3Z M12 9v5"/><path d="M12 17h.01"/></>,
  moon: <path d="M20 14A8 8 0 0 1 10 4 9 9 0 1 0 20 14Z"/>,
  sun: <><circle cx="12" cy="12" r="4"/><path d="M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1 1 M18 18l1 1 M5 19l1-1 M18 6l1-1"/></>,
};
export default function Icon({ name }: { name: Name }) {
  return <svg className="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

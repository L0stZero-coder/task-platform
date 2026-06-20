import { BarChart3 } from 'lucide-react';
import PageHeader from '../components/PageHeader.jsx';
export default function ReportsPage() { return <div className="page"><PageHeader eyebrow="Performance" title="Reports" description="Daily, weekly, staff, and overdue task reports will live here." /><div className="empty-page"><BarChart3 size={30} /><h2>Reporting foundation is ready</h2><p>The next milestone will add date filters, staff performance, and CSV downloads generated from MySQL.</p></div></div>; }

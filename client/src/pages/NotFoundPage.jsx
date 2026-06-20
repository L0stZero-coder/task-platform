import { Link } from 'react-router-dom';
export default function NotFoundPage() { return <main className="not-found"><span>404</span><h1>This aisle doesn’t exist.</h1><Link to="/board" className="primary-button">Return to task board</Link></main>; }

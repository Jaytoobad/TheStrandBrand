import { Link } from 'react-router-dom';
import usePageMeta from '../hooks/usePageMeta';

export default function NotFound() {
  usePageMeta('Page not found', undefined, { noindex: true });

  return (
    <div className="container section empty-state">
      <h1>404</h1>
      <p>We couldn't find the page you're looking for.</p>
      <Link to="/" className="btn btn-primary">Back Home</Link>
    </div>
  );
}

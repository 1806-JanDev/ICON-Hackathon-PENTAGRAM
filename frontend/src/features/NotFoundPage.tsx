import { Link } from 'react-router-dom';
import { EmptyState, buttonClasses } from '@/components/ui';

export function NotFoundPage() {
  return (
    <EmptyState
      title="Page not found"
      description="The page you are looking for does not exist."
      action={
        <Link to="/" className={buttonClasses('primary')}>
          Go home
        </Link>
      }
    />
  );
}

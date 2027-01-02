// Purpose: Shown for any address that is not a page in the app.

import { Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, EmptyState } from '../components/ui.jsx';

export default function NotFound() {
  return (
    <Card>
      <EmptyState
        icon={Compass}
        title="Page not found"
        message="The page you were looking for does not exist or has moved."
        action={
          <Link to="/" className="btn btn-primary">
            <span>Back to dashboard</span>
          </Link>
        }
      />
    </Card>
  );
}

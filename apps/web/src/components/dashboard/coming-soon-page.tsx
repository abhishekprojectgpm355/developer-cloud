import type { LucideIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export function ComingSoonPage({
  title,
  description,
  icon: Icon,
}: {
  title: string;
  description: string;
  icon: LucideIcon;
}) {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <p className="text-sm text-[var(--muted-foreground)] mt-1">{description}</p>
        </div>
        <Badge variant="warning">Coming Soon</Badge>
      </div>

      <Card>
        <CardHeader>
          <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--muted)] text-[var(--muted-foreground)]">
            <Icon className="h-5 w-5" />
          </div>
          <CardTitle>{title} is not enabled yet</CardTitle>
          <CardDescription>
            This service is planned for an upcoming Developer Cloud sprint. Resource provisioning and live metrics are disabled in this local foundation release.
          </CardDescription>
        </CardHeader>
        <CardContent className="text-sm text-[var(--muted-foreground)]">
          Active capabilities in this release: Platform Authentication, Account Settings, PostgreSQL persistence, and session/rate-limit storage.
        </CardContent>
      </Card>
    </div>
  );
}

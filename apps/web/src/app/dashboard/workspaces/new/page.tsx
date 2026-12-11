'use client';

import { CreateWorkspaceForm } from '@/components/dashboard/create-workspace-form';

export default function NewWorkspacePage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">New Workspace</h1>
        <p className="text-sm text-[var(--muted-foreground)] mt-1">
          Create an isolated workspace for a team or product line.
        </p>
      </div>
      <CreateWorkspaceForm />
    </div>
  );
}

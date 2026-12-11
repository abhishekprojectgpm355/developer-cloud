import { redirect } from 'next/navigation';

export default async function LegacyWorkspacePage({ params }: { params: Promise<{ path?: string[] }> }) {
  const { path = [] } = await params;
  const [workspace, section, item, subsection, , service, resource] = path;
  if (!workspace) redirect('/dashboard/workspaces');

  const query = new URLSearchParams({ workspace });
  if (section === 'operations') {
    redirect(`/dashboard/operations${item ? '/' + encodeURIComponent(item) : ''}?${query}`);
  }
  if (section === 'projects' && item) {
    if (subsection === 'environments') {
      redirect(`/dashboard/resources${service && resource ? '/' + encodeURIComponent(resource) : ''}?${query}`);
    }
    const suffix = subsection === 'credentials' ? '/credentials' : '';
    redirect(`/dashboard/projects/${encodeURIComponent(item)}${suffix}?${query}`);
  }
  redirect(`/dashboard/projects?${query}`);
}

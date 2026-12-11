# Customer Onboarding

## Account Lifecycle
- Registration, login, logout, email verification, and password recovery use Better Auth (`/signup`, `/login`, `/api/auth/*`).
- Developer Cloud control-plane accounts remain strictly separate from customer application authentication realms.

## Guided First-Time Onboarding (`/dashboard/onboarding`)
- 8-stage checklist persisted in `localStorage` so interrupted onboarding resumes cleanly without creating duplicate workspaces or projects.
- Customers select or create a workspace/project/environment, choose a cloud service from `CLOUD_SERVICES_CATALOG`, and navigate to the real provisioning workflow.

CREATE TABLE "managed_subdomain" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "hostname" TEXT NOT NULL,
    "target" TEXT,
    "verificationLabel" TEXT,
    "verificationValue" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "managed_subdomain_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "managed_subdomain_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "managed_subdomain_hostname_key" ON "managed_subdomain"("hostname");
CREATE INDEX "managed_subdomain_workspaceId_idx" ON "managed_subdomain"("workspaceId");

GRANT SELECT, INSERT, UPDATE ON TABLE "managed_subdomain" TO cloud_app;

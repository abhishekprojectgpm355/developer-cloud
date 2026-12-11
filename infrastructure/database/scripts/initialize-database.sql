\set ON_ERROR_STOP on

BEGIN ISOLATION LEVEL READ COMMITTED;

SET LOCAL lock_timeout = '15s';
SET LOCAL statement_timeout = '60s';

SELECT pg_advisory_xact_lock(24040651);

SELECT set_config('app.expected_state', :'expected_state', true);

DO $expected$
DECLARE
    req text := current_setting('app.expected_state', true);
BEGIN
    IF req IS NULL OR req NOT IN ('EXISTING', 'FRESH', 'ANY') THEN
        RAISE EXCEPTION 'Invalid or missing expected_state';
    END IF;
END
$expected$;

DO $identity$
BEGIN
    IF current_database() <> 'developer_cloud'
       OR session_user <> 'cloud_bootstrap'
       OR current_user <> 'cloud_bootstrap' THEN
        RAISE EXCEPTION 'Unexpected initialization identity';
    END IF;
END
$identity$;

SELECT
    (
        NOT EXISTS (
            SELECT 1 FROM pg_roles
            WHERE rolname IN (
                'cloud_app',
                'cloud_migrator'
            )
        )
        AND NOT EXISTS (
            SELECT 1 FROM pg_namespace
            WHERE nspname = 'cloud'
        )
    ) AS init_fresh,
    (
        (
            SELECT COUNT(*) FROM pg_roles
            WHERE rolname IN (
                'cloud_app',
                'cloud_migrator'
            )
        ) = 2
        AND EXISTS (
            SELECT 1 FROM pg_namespace
            WHERE nspname = 'cloud'
        )
    ) AS init_existing
\gset

\if :init_fresh

DO $state_policy$
BEGIN
    IF current_setting('app.expected_state', true) = 'EXISTING' THEN
        RAISE EXCEPTION 'Expected EXISTING database state, found FRESH';
    END IF;
END
$state_policy$;

\echo INIT_STATE: FRESH

-- Must execute inside the provisioning transaction.

SELECT pg_advisory_xact_lock(24040651);

DO $guard$
DECLARE
    role_count integer;
    schema_exists boolean;
BEGIN
    IF current_database() <> 'developer_cloud' THEN
        RAISE EXCEPTION 'Unexpected database identity';
    END IF;

    IF session_user <> 'cloud_bootstrap'
       OR current_user <> 'cloud_bootstrap' THEN
        RAISE EXCEPTION 'Unexpected bootstrap identity';
    END IF;

    SELECT COUNT(*)
    INTO role_count
    FROM pg_roles
    WHERE rolname IN (
        'cloud_app',
        'cloud_migrator'
    );

    SELECT EXISTS (
        SELECT 1
        FROM pg_namespace
        WHERE nspname = 'cloud'
    )
    INTO schema_exists;

    IF role_count = 2 THEN
        RAISE EXCEPTION
            'Restricted roles already exist; use verification';
    END IF;

    IF role_count = 1 THEN
        RAISE EXCEPTION
            'Partial role initialization detected';
    END IF;

    IF schema_exists THEN
        RAISE EXCEPTION
            'Unexpected existing cloud schema';
    END IF;

    RAISE NOTICE
        'PASS: Fresh provisioning safety guard';
END
$guard$;


-- Create roles only when they do not exist.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'cloud_migrator'
    ) THEN
        CREATE ROLE cloud_migrator NOLOGIN;
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'cloud_app'
    ) THEN
        CREATE ROLE cloud_app NOLOGIN;
    END IF;
END
$$;

-- Migration role
ALTER ROLE cloud_migrator
    LOGIN
    NOSUPERUSER
    NOCREATEDB
    NOCREATEROLE
    NOREPLICATION
    NOBYPASSRLS
    NOINHERIT
    CONNECTION LIMIT 5
    PASSWORD :'migrator_password';

-- Runtime role
ALTER ROLE cloud_app
    LOGIN
    NOSUPERUSER
    NOCREATEDB
    NOCREATEROLE
    NOREPLICATION
    NOBYPASSRLS
    NOINHERIT
    CONNECTION LIMIT 20
    PASSWORD :'app_password';

-- Restrict database-level privileges.
REVOKE ALL ON DATABASE developer_cloud
    FROM PUBLIC;

REVOKE ALL ON DATABASE developer_cloud
    FROM cloud_app, cloud_migrator;

GRANT CONNECT ON DATABASE developer_cloud
    TO cloud_app, cloud_migrator;

-- Restrict public schema.
REVOKE ALL ON SCHEMA public FROM PUBLIC;

-- Create dedicated application schema.
CREATE SCHEMA IF NOT EXISTS cloud
    AUTHORIZATION cloud_migrator;

ALTER SCHEMA cloud OWNER TO cloud_migrator;

REVOKE ALL ON SCHEMA cloud FROM PUBLIC;
REVOKE ALL ON SCHEMA cloud FROM cloud_app;

GRANT USAGE ON SCHEMA cloud TO cloud_app;

-- Set controlled search paths.
ALTER ROLE cloud_app
    IN DATABASE developer_cloud
    SET search_path TO cloud;

ALTER ROLE cloud_migrator
    IN DATABASE developer_cloud
    SET search_path TO cloud;

-- Runtime protection.
ALTER ROLE cloud_app
    IN DATABASE developer_cloud
    SET statement_timeout TO '30s';

ALTER ROLE cloud_app
    IN DATABASE developer_cloud
    SET lock_timeout TO '5s';

ALTER ROLE cloud_app
    IN DATABASE developer_cloud
    SET idle_in_transaction_session_timeout TO '30s';

-- Prevent PUBLIC execution of future
-- functions created by the migrator.
ALTER DEFAULT PRIVILEGES
    FOR ROLE cloud_migrator
    REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

REVOKE CONNECT ON DATABASE postgres
FROM PUBLIC, cloud_app, cloud_migrator;

REVOKE CONNECT ON DATABASE template1
FROM PUBLIC, cloud_app, cloud_migrator;

REVOKE CONNECT ON DATABASE template0
FROM PUBLIC, cloud_app, cloud_migrator;

GRANT CONNECT ON DATABASE developer_cloud
TO cloud_app, cloud_migrator;

\elif :init_existing

DO $state_policy$
BEGIN
    IF current_setting('app.expected_state', true) = 'FRESH' THEN
        RAISE EXCEPTION 'Expected FRESH database state, found EXISTING';
    END IF;
END
$state_policy$;

\echo INIT_STATE: EXISTING
\echo Existing database selected for verification only.

\else

DO $partial$
BEGIN
    RAISE EXCEPTION
        'Partial or inconsistent initialization detected';
END
$partial$;

\endif

COMMIT;

\echo PASS: Initialization transaction completed

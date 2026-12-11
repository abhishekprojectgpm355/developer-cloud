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

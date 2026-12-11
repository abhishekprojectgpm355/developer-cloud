\set ON_ERROR_STOP on

DO $$
DECLARE
    rule_count integer;
    invalid_rules integer;
    mismatch_count integer;
    role_count integer;
BEGIN
    IF current_database() <> 'developer_cloud' THEN
        RAISE EXCEPTION 'FAIL: Unexpected database';
    END IF;

    IF session_user <> 'cloud_bootstrap' OR current_user <> 'cloud_bootstrap' THEN
        RAISE EXCEPTION 'FAIL: Unexpected administrative role';
    END IF;

    IF current_setting('password_encryption') <> 'scram-sha-256' THEN
        RAISE EXCEPTION 'FAIL: Password encryption policy';
    END IF;

    IF current_setting('hba_file') <> '/etc/postgresql/pg_hba.conf' THEN
        RAISE EXCEPTION 'FAIL: Unexpected HBA file';
    END IF;

    SELECT
        COUNT(*),
        COUNT(*) FILTER (WHERE error IS NOT NULL)
    INTO
        rule_count,
        invalid_rules
    FROM pg_hba_file_rules;

    IF rule_count <> 9 OR invalid_rules <> 0 THEN
        RAISE EXCEPTION 'FAIL: Unexpected HBA rule count or parse error';
    END IF;

    WITH expected(rule_number, type, database, user_name, address, netmask, auth_method) AS (
        VALUES
            (1, 'local', ARRAY['all']::text[], ARRAY['cloud_bootstrap']::text[], NULL::text, NULL::text, 'scram-sha-256'),
            (2, 'local', ARRAY['developer_cloud']::text[], ARRAY['cloud_app','cloud_migrator']::text[], NULL::text, NULL::text, 'scram-sha-256'),
            (3, 'host',  ARRAY['all']::text[], ARRAY['cloud_bootstrap']::text[], '127.0.0.1', '255.255.255.255', 'scram-sha-256'),
            (4, 'host',  ARRAY['all']::text[], ARRAY['cloud_bootstrap']::text[], '::1', 'ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff', 'scram-sha-256'),
            (5, 'host',  ARRAY['developer_cloud']::text[], ARRAY['cloud_app','cloud_migrator']::text[], '0.0.0.0', '0.0.0.0', 'scram-sha-256'),
            (6, 'host',  ARRAY['developer_cloud']::text[], ARRAY['cloud_app','cloud_migrator']::text[], '::', '::', 'scram-sha-256'),
            (7, 'local', ARRAY['all']::text[], ARRAY['all']::text[], NULL::text, NULL::text, 'reject'),
            (8, 'host',  ARRAY['all']::text[], ARRAY['all']::text[], '0.0.0.0', '0.0.0.0', 'reject'),
            (9, 'host',  ARRAY['all']::text[], ARRAY['all']::text[], '::', '::', 'reject')
    )
    SELECT COUNT(*)
    INTO mismatch_count
    FROM expected e
    FULL OUTER JOIN pg_hba_file_rules r
        ON r.rule_number = e.rule_number
    WHERE r.rule_number IS NULL
       OR e.rule_number IS NULL
       OR r.type IS DISTINCT FROM e.type
       OR r.database IS DISTINCT FROM e.database
       OR r.user_name IS DISTINCT FROM e.user_name
       OR r.address IS DISTINCT FROM e.address
       OR r.netmask IS DISTINCT FROM e.netmask
       OR r.auth_method IS DISTINCT FROM e.auth_method
       OR (r.options IS NOT NULL AND cardinality(r.options) > 0);

    IF mismatch_count <> 0 THEN
        RAISE EXCEPTION 'FAIL: Exact HBA policy mismatch (% differences)', mismatch_count;
    END IF;

    SELECT COUNT(*)
    INTO role_count
    FROM pg_authid
    WHERE rolname IN ('cloud_bootstrap', 'cloud_app', 'cloud_migrator')
      AND rolpassword IS NOT NULL
      AND rolpassword LIKE 'SCRAM-SHA-256$%';

    IF role_count <> 3 THEN
        RAISE EXCEPTION 'FAIL: Missing role or non-SCRAM password verifier';
    END IF;

    RAISE NOTICE 'PASS: Database identity';
    RAISE NOTICE 'PASS: SCRAM password encryption';
    RAISE NOTICE 'PASS: Exact 9-rule HBA policy baseline';
    RAISE NOTICE 'PASS: Stored password verifier format (3/3 roles)';
END
$$;

\echo PASS: Authentication configuration verification

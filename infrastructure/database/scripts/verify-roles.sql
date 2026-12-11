\set ON_ERROR_STOP on

SELECT
    rolname,
    rolcanlogin AS can_login,
    rolsuper AS superuser,
    rolcreatedb AS create_db,
    rolcreaterole AS create_role,
    rolreplication AS replication,
    rolbypassrls AS bypass_rls,
    rolinherit AS inherit,
    rolconnlimit AS connection_limit
FROM pg_roles
WHERE rolname IN (
    'cloud_bootstrap',
    'cloud_migrator',
    'cloud_app'
)
ORDER BY rolname;

SELECT
    nspname AS schema_name,
    pg_get_userbyid(nspowner) AS owner
FROM pg_namespace
WHERE nspname IN ('public', 'cloud');

DO $$
DECLARE
    role_count integer;
    membership_count integer;
    db_owner text;
    cloud_owner text;
    app_config text[];
    migrator_config text[];
    defacl_count integer;
    app_owned_objects integer;
BEGIN
    SELECT COUNT(*)
    INTO role_count
    FROM pg_roles
    WHERE rolname IN ('cloud_bootstrap', 'cloud_migrator', 'cloud_app');

    IF role_count <> 3 THEN
        RAISE EXCEPTION 'FAIL: Missing required database roles';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'cloud_app'
          AND rolcanlogin
          AND NOT rolsuper
          AND NOT rolcreatedb
          AND NOT rolcreaterole
          AND NOT rolreplication
          AND NOT rolbypassrls
          AND NOT rolinherit
          AND rolconnlimit = 20
    ) THEN
        RAISE EXCEPTION 'FAIL: cloud_app role attributes or connection limit drift';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'cloud_migrator'
          AND rolcanlogin
          AND NOT rolsuper
          AND NOT rolcreatedb
          AND NOT rolcreaterole
          AND NOT rolreplication
          AND NOT rolbypassrls
          AND NOT rolinherit
          AND rolconnlimit = 5
    ) THEN
        RAISE EXCEPTION 'FAIL: cloud_migrator role attributes or connection limit drift';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'cloud_bootstrap'
          AND rolcanlogin
          AND rolsuper
    ) THEN
        RAISE EXCEPTION 'FAIL: cloud_bootstrap role attributes drift';
    END IF;

    SELECT COUNT(*)
    INTO membership_count
    FROM pg_auth_members
    WHERE member IN (
        SELECT oid FROM pg_roles
        WHERE rolname IN ('cloud_app', 'cloud_migrator')
    );

    IF membership_count <> 0 THEN
        RAISE EXCEPTION 'FAIL: Unexpected role membership detected';
    END IF;

    SELECT pg_get_userbyid(datdba)
    INTO db_owner
    FROM pg_database
    WHERE datname = 'developer_cloud';

    IF db_owner IS DISTINCT FROM 'cloud_bootstrap' THEN
        RAISE EXCEPTION 'FAIL: Unexpected developer_cloud owner';
    END IF;

    IF has_database_privilege('public', 'developer_cloud', 'CONNECT')
       OR has_database_privilege('public', 'developer_cloud', 'CREATE')
       OR has_database_privilege('public', 'developer_cloud', 'TEMP') THEN
        RAISE EXCEPTION 'FAIL: PUBLIC has developer_cloud database privileges';
    END IF;

    IF NOT has_database_privilege('cloud_app', 'developer_cloud', 'CONNECT')
       OR has_database_privilege('cloud_app', 'developer_cloud', 'CREATE')
       OR has_database_privilege('cloud_app', 'developer_cloud', 'TEMP') THEN
        RAISE EXCEPTION 'FAIL: cloud_app developer_cloud privilege drift';
    END IF;

    IF NOT has_database_privilege('cloud_migrator', 'developer_cloud', 'CONNECT')
       OR has_database_privilege('cloud_migrator', 'developer_cloud', 'CREATE')
       OR has_database_privilege('cloud_migrator', 'developer_cloud', 'TEMP') THEN
        RAISE EXCEPTION 'FAIL: cloud_migrator developer_cloud privilege drift';
    END IF;

    IF has_database_privilege('cloud_app', 'postgres', 'CONNECT')
       OR has_database_privilege('cloud_app', 'template0', 'CONNECT')
       OR has_database_privilege('cloud_app', 'template1', 'CONNECT')
       OR has_database_privilege('cloud_migrator', 'postgres', 'CONNECT')
       OR has_database_privilege('cloud_migrator', 'template0', 'CONNECT')
       OR has_database_privilege('cloud_migrator', 'template1', 'CONNECT') THEN
        RAISE EXCEPTION 'FAIL: Restricted role has CONNECT on system database';
    END IF;

    IF has_schema_privilege('public', 'public', 'USAGE')
       OR has_schema_privilege('public', 'public', 'CREATE')
       OR has_schema_privilege('cloud_app', 'public', 'USAGE')
       OR has_schema_privilege('cloud_app', 'public', 'CREATE')
       OR has_schema_privilege('cloud_migrator', 'public', 'USAGE')
       OR has_schema_privilege('cloud_migrator', 'public', 'CREATE') THEN
        RAISE EXCEPTION 'FAIL: Excess privileges on public schema';
    END IF;

    SELECT pg_get_userbyid(nspowner)
    INTO cloud_owner
    FROM pg_namespace
    WHERE nspname = 'cloud';

    IF cloud_owner IS DISTINCT FROM 'cloud_migrator' THEN
        RAISE EXCEPTION 'FAIL: cloud schema missing or unexpected owner';
    END IF;

    IF has_schema_privilege('public', 'cloud', 'USAGE')
       OR has_schema_privilege('public', 'cloud', 'CREATE')
       OR NOT has_schema_privilege('cloud_app', 'cloud', 'USAGE')
       OR has_schema_privilege('cloud_app', 'cloud', 'CREATE')
       OR NOT has_schema_privilege('cloud_migrator', 'cloud', 'USAGE')
       OR NOT has_schema_privilege('cloud_migrator', 'cloud', 'CREATE') THEN
        RAISE EXCEPTION 'FAIL: cloud schema privilege drift';
    END IF;

    SELECT setconfig
    INTO app_config
    FROM pg_db_role_setting
    WHERE setdatabase = (SELECT oid FROM pg_database WHERE datname = 'developer_cloud')
      AND setrole = (SELECT oid FROM pg_roles WHERE rolname = 'cloud_app');

    IF app_config IS NULL
       OR NOT ('search_path=cloud' = ANY(app_config))
       OR NOT ('statement_timeout=30s' = ANY(app_config))
       OR NOT ('lock_timeout=5s' = ANY(app_config))
       OR NOT ('idle_in_transaction_session_timeout=30s' = ANY(app_config)) THEN
        RAISE EXCEPTION 'FAIL: cloud_app role settings drift';
    END IF;

    SELECT setconfig
    INTO migrator_config
    FROM pg_db_role_setting
    WHERE setdatabase = (SELECT oid FROM pg_database WHERE datname = 'developer_cloud')
      AND setrole = (SELECT oid FROM pg_roles WHERE rolname = 'cloud_migrator');

    IF migrator_config IS NULL OR NOT ('search_path=cloud' = ANY(migrator_config)) THEN
        RAISE EXCEPTION 'FAIL: cloud_migrator search_path drift';
    END IF;

    SELECT COUNT(*)
    INTO defacl_count
    FROM pg_default_acl d
    WHERE d.defaclrole = (SELECT oid FROM pg_roles WHERE rolname = 'cloud_migrator')
      AND d.defaclnamespace = 0
      AND d.defaclobjtype = 'f';

    IF defacl_count <> 1 THEN
        RAISE EXCEPTION 'FAIL: Expected global default function privilege policy missing';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_default_acl d
        CROSS JOIN LATERAL aclexplode(d.defaclacl) a
        WHERE d.defaclrole = (SELECT oid FROM pg_roles WHERE rolname = 'cloud_migrator')
          AND d.defaclobjtype = 'f'
          AND (
              (a.grantee = 0 AND (a.privilege_type = 'EXECUTE' OR a.is_grantable))
              OR (a.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'cloud_app') AND a.is_grantable)
          )
    ) THEN
        RAISE EXCEPTION 'FAIL: Default function ACL grants EXECUTE or grant option to PUBLIC or cloud_app';
    END IF;

    SELECT
        (SELECT COUNT(*) FROM pg_class WHERE relowner = (SELECT oid FROM pg_roles WHERE rolname = 'cloud_app'))
        + (SELECT COUNT(*) FROM pg_proc WHERE proowner = (SELECT oid FROM pg_roles WHERE rolname = 'cloud_app'))
        + (SELECT COUNT(*) FROM pg_type WHERE typowner = (SELECT oid FROM pg_roles WHERE rolname = 'cloud_app'))
    INTO app_owned_objects;

    IF app_owned_objects <> 0 THEN
        RAISE EXCEPTION 'FAIL: Unexpected objects owned by cloud_app';
    END IF;

    RAISE NOTICE 'PASS: Fail-closed role, privilege, setting, and ownership verification';
END
$$;

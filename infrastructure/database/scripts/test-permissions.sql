
\set ON_ERROR_STOP on

BEGIN;

-- ==========================================
-- 1. Validate role attributes
-- ==========================================

DO $$
DECLARE
    valid_roles integer;
BEGIN
    SELECT COUNT(*)
    INTO valid_roles
    FROM pg_roles
    WHERE rolname IN ('cloud_app', 'cloud_migrator')
      AND rolcanlogin
      AND NOT rolsuper
      AND NOT rolcreatedb
      AND NOT rolcreaterole
      AND NOT rolreplication
      AND NOT rolbypassrls
      AND NOT rolinherit;

    IF valid_roles <> 2 THEN
        RAISE EXCEPTION 'FAIL: Invalid role attributes';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM pg_auth_members
        WHERE member IN (
            SELECT oid FROM pg_roles
            WHERE rolname IN (
                'cloud_app', 'cloud_migrator'
            )
        )
    ) THEN
        RAISE EXCEPTION 'FAIL: Unexpected role membership';
    END IF;

    RAISE NOTICE 'PASS: Restricted role attributes';
END
$$;

-- ==========================================
-- 2. Validate effective privileges
-- ==========================================

DO $$
BEGIN
    IF NOT has_database_privilege(
        'cloud_app', 'developer_cloud', 'CONNECT'
    ) THEN
        RAISE EXCEPTION 'FAIL: Missing CONNECT privilege';
    END IF;

    IF has_database_privilege(
        'cloud_app', 'developer_cloud', 'CREATE'
    ) OR has_database_privilege(
        'cloud_app', 'developer_cloud', 'TEMP'
    ) THEN
        RAISE EXCEPTION 'FAIL: Excess database privileges';
    END IF;

    IF has_schema_privilege(
        'cloud_app', 'cloud', 'CREATE'
    ) OR has_schema_privilege(
        'cloud_app', 'public', 'CREATE'
    ) THEN
        RAISE EXCEPTION 'FAIL: Excess schema privileges';
    END IF;

    IF NOT has_schema_privilege(
        'cloud_app', 'cloud', 'USAGE'
    ) THEN
        RAISE EXCEPTION 'FAIL: Missing schema usage';
    END IF;

    RAISE NOTICE 'PASS: Effective database privileges';
END
$$;

-- ==========================================
-- 3. Migrator creates test objects
-- ==========================================

SET LOCAL ROLE cloud_migrator;

CREATE TABLE cloud.__permission_test (
    id integer PRIMARY KEY,
    name text NOT NULL
);

CREATE TABLE cloud.__private_permission_test (
    id integer PRIMARY KEY,
    secret_value text NOT NULL
);

CREATE FUNCTION cloud.__private_fn()
RETURNS text
LANGUAGE sql
AS $$
    SELECT 'private-fn-ok'::text;
$$;

CREATE FUNCTION cloud.__granted_fn()
RETURNS text
LANGUAGE sql
AS $$
    SELECT 'granted-fn-ok'::text;
$$;

REVOKE ALL ON FUNCTION cloud.__granted_fn() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloud.__granted_fn() TO cloud_app;

INSERT INTO cloud.__private_permission_test
VALUES (1, 'synthetic-test-data');

GRANT SELECT, INSERT, UPDATE, DELETE
ON cloud.__permission_test
TO cloud_app;

DO $$
BEGIN
    RAISE NOTICE 'PASS: Migrator can create tables';
END
$$;

RESET ROLE;

-- ==========================================
-- 4. Simulate application privileges
-- ==========================================

SET LOCAL ROLE cloud_app;

DO $$
DECLARE
    test_value text;
BEGIN
    INSERT INTO cloud.__permission_test
    VALUES (1, 'initial');

    SELECT name INTO test_value
    FROM cloud.__permission_test
    WHERE id = 1;

    IF test_value IS DISTINCT FROM 'initial' THEN
        RAISE EXCEPTION 'FAIL: SELECT verification';
    END IF;

    UPDATE cloud.__permission_test
    SET name = 'updated'
    WHERE id = 1;

    SELECT name INTO test_value
    FROM cloud.__permission_test
    WHERE id = 1;

    IF test_value IS DISTINCT FROM 'updated' THEN
        RAISE EXCEPTION 'FAIL: UPDATE verification';
    END IF;

    DELETE FROM cloud.__permission_test
    WHERE id = 1;

    IF EXISTS (
        SELECT 1 FROM cloud.__permission_test
        WHERE id = 1
    ) THEN
        RAISE EXCEPTION 'FAIL: DELETE verification';
    END IF;

    IF cloud.__granted_fn() IS DISTINCT FROM 'granted-fn-ok' THEN
        RAISE EXCEPTION 'FAIL: Granted function execution';
    END IF;

    RAISE NOTICE 'PASS: Authorized CRUD operations';
END
$$;

-- ==========================================
-- 5. Unauthorized operations must fail
-- ==========================================

DO $$
DECLARE
    operation text;
BEGIN
    FOREACH operation IN ARRAY ARRAY[
        'CREATE TABLE cloud.__unauthorized_table (id int)',
        'ALTER TABLE cloud.__permission_test ADD COLUMN x int',
        'DROP TABLE cloud.__permission_test',
        'TRUNCATE TABLE cloud.__permission_test',
        'CREATE SCHEMA __unauthorized_schema',
        'CREATE TEMP TABLE __unauthorized_temp (id int)',
        'CREATE ROLE __unauthorized_role',
        'SELECT * FROM cloud.__private_permission_test',
        'INSERT INTO cloud.__private_permission_test VALUES (2, ''test'')',
        'UPDATE cloud.__private_permission_test SET secret_value = ''changed''',
        'DELETE FROM cloud.__private_permission_test',
        'SELECT cloud.__private_fn()'
    ]
    LOOP
        BEGIN
            EXECUTE operation;

            RAISE EXCEPTION
                'FAIL: Unauthorized operation allowed: %',
                operation;

        EXCEPTION
            WHEN insufficient_privilege THEN
                RAISE NOTICE
                    'PASS: Unauthorized operation blocked: %',
                    operation;
        END;
    END LOOP;
END
$$;

RESET ROLE;

-- ==========================================
-- 6. Migrator DDL verification
-- ==========================================

SET LOCAL ROLE cloud_migrator;

ALTER TABLE cloud.__permission_test
ADD COLUMN description text;

DROP TABLE cloud.__permission_test;

DROP TABLE cloud.__private_permission_test;

DROP FUNCTION cloud.__private_fn();

DROP FUNCTION cloud.__granted_fn();

DO $$
BEGIN
    RAISE NOTICE 'PASS: Migrator ALTER and DROP';
END
$$;

RESET ROLE;

-- ==========================================
-- 7. Rollback all test changes
-- ==========================================

ROLLBACK;

\echo PASS: Transactional permission tests completed

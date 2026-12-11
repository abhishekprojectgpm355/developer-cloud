\set ON_ERROR_STOP on

BEGIN;

REVOKE CONNECT ON DATABASE postgres
FROM PUBLIC, cloud_app, cloud_migrator;

REVOKE CONNECT ON DATABASE template1
FROM PUBLIC, cloud_app, cloud_migrator;

REVOKE CONNECT ON DATABASE template0
FROM PUBLIC, cloud_app, cloud_migrator;

GRANT CONNECT ON DATABASE developer_cloud
TO cloud_app, cloud_migrator;

COMMIT;

SELECT
    datname,
    datallowconn,
    has_database_privilege(
        'cloud_app', datname, 'CONNECT'
    ) AS app_connect,
    has_database_privilege(
        'cloud_migrator', datname, 'CONNECT'
    ) AS migrator_connect
FROM pg_database
ORDER BY datname;

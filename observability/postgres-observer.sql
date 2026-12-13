-- Installed only through explicit setup on the validated standard PostgreSQL cluster.
CREATE SCHEMA bunny_observability AUTHORIZATION bunny_admin;
REVOKE ALL ON SCHEMA bunny_observability FROM PUBLIC;

CREATE FUNCTION bunny_observability.database_metrics()
RETURNS TABLE (
    connections integer, commits bigint, rollbacks bigint,
    tuples_read bigint, tuples_changed bigint, database_bytes bigint, waiting_locks bigint
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $metrics$
    SELECT numbackends, xact_commit, xact_rollback, tup_returned,
           tup_inserted + tup_updated + tup_deleted, pg_database_size(datid),
           (SELECT count(*) FROM pg_locks WHERE NOT granted AND pid IN
             (SELECT pid FROM pg_stat_activity WHERE datname = 'bunny_talks'))
    FROM pg_stat_database
    WHERE datname = 'bunny_talks'
$metrics$;

REVOKE ALL ON FUNCTION bunny_observability.database_metrics() FROM PUBLIC;
GRANT USAGE ON SCHEMA bunny_observability TO bunny_observer;
GRANT EXECUTE ON FUNCTION bunny_observability.database_metrics() TO bunny_observer;

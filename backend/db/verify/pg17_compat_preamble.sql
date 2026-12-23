-- Local Verification Compatibility Shim (PostgreSQL 17 without PostGIS OS package)
-- DO NOT USE IN PRODUCTION OR DOCKER (infra/docker-compose.yml uses postgis/postgis:16-3.4).
-- Allows running 001_init_schema.sql and 001_seed_data.sql verbatim on vanilla PostgreSQL 17.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "cube";
CREATE EXTENSION IF NOT EXISTS "earthdistance";

CREATE DOMAIN geography AS point;

CREATE OR REPLACE FUNCTION ST_MakePoint(lon DOUBLE PRECISION, lat DOUBLE PRECISION)
RETURNS point AS $$
  SELECT point(lon, lat);
$$ LANGUAGE sql IMMUTABLE;

CREATE OR REPLACE FUNCTION ST_SetSRID(p point, srid INT)
RETURNS point AS $$
  SELECT p;
$$ LANGUAGE sql IMMUTABLE;

CREATE OR REPLACE FUNCTION ST_DWithin(a point, b point, meters DOUBLE PRECISION)
RETURNS BOOLEAN AS $$
  SELECT (earth_distance(ll_to_earth(a[1], a[0]), ll_to_earth(b[1], b[0])) <= meters);
$$ LANGUAGE sql IMMUTABLE;

CREATE OR REPLACE FUNCTION ST_Distance(a point, b point)
RETURNS DOUBLE PRECISION AS $$
  SELECT earth_distance(ll_to_earth(a[1], a[0]), ll_to_earth(b[1], b[0]));
$$ LANGUAGE sql IMMUTABLE;

-- The hotel booking app's tables. PostgreSQL runs this file once, when the database is first created.
-- Rooms owns the rooms table and Reservations owns the reservations table, so there is no foreign key
-- between them: each module keeps its own data (L03).

ALTER SYSTEM SET wal_level = replica;
ALTER SYSTEM SET hba_file = '/docker-entrypoint-initdb.d/pg_hba.conf';
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE SEQUENCE reservation_id_seq START WITH 101;

CREATE TABLE rooms (
    number text PRIMARY KEY,
    type   text NOT NULL
);

CREATE TABLE reservations (
    id          text PRIMARY KEY,   -- R101, R102 ...: a second R101 is refused
    guest_name  text NOT NULL,
    guest_email text NOT NULL,
    room        text NOT NULL,
    check_in    date NOT NULL,
    check_out   date NOT NULL,
    status      text NOT NULL CHECK (status IN ('Confirmed', 'Cancelled')),
    CHECK (check_out > check_in),
    CONSTRAINT no_overlapping_confirmed_reservations
        EXCLUDE USING gist (
            room WITH =,
            daterange(check_in, check_out, '[)') WITH &&
        ) WHERE (status = 'Confirmed')
);

CREATE TABLE coordinator_decisions (
    transaction_id text PRIMARY KEY,
    status text NOT NULL CHECK (status IN ('Prepared', 'Committed', 'Aborted')),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE outbox (
    id text PRIMARY KEY,
    type text NOT NULL,
    payload jsonb NOT NULL,
    published boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE emails (
    message_id text PRIMARY KEY,
    status text NOT NULL CHECK (status IN ('Sent', 'Skipped')),
    handled_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE saga_runs (
    saga_id text PRIMARY KEY,
    status text NOT NULL CHECK (status IN ('Pending', 'Holding', 'Charging', 'Confirmed', 'Compensating', 'RefundRequired', 'Cancelled', 'Declined')),
    reservation_id text,
    card_action text,
    error text,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE clashes (
    resource text NOT NULL,
    request_id text NOT NULL,
    machine text NOT NULL,
    version jsonb NOT NULL,
    outcome text NOT NULL CHECK (outcome IN ('Accepted', 'Refused', 'Clash')),
    detail text,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (resource, request_id, machine)
);

CREATE TABLE idempotency_keys (
    key            text PRIMARY KEY,
    request_hash   text NOT NULL,
    outcome        text NOT NULL,
    reservation_id text,
    notification_failed boolean NOT NULL DEFAULT false
);

INSERT INTO rooms (number, type) VALUES ('R7', 'Standard'), ('R8', 'Deluxe');

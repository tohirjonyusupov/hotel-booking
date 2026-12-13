CREATE TABLE deposits (
    reservation_id text PRIMARY KEY,
    amount numeric NOT NULL CHECK (amount >= 0),
    status text NOT NULL CHECK (status IN ('Prepared', 'Paid', 'Declined', 'RolledBack'))
);

INSERT INTO deposits (reservation_id, amount, status) VALUES ('demo-none', 0, 'Declined');

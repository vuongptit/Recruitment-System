CREATE TABLE company_identity_projection (
    company_id UUID PRIMARY KEY,
    version BIGINT NOT NULL DEFAULT 0,
    name TEXT NOT NULL DEFAULT '',
    avatar_url TEXT NOT NULL DEFAULT '',
    bootstrapped BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE company_member_projection (
    company_id UUID NOT NULL REFERENCES company_identity_projection(company_id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    role TEXT NOT NULL DEFAULT 'MEMBER',
    display_name TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (company_id, user_id)
);
CREATE INDEX company_member_projection_user_idx ON company_member_projection(user_id, company_id);

CREATE TABLE company_identity_projection_bootstrap (
    id BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (id),
    complete BOOLEAN NOT NULL DEFAULT FALSE,
    source_watermark TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO company_identity_projection_bootstrap(id, complete) VALUES (TRUE, FALSE);

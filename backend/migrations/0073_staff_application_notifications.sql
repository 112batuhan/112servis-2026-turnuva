-- Staff application notifications (the table and its link come in 0074: a new enum value
-- can't be named in the transaction that adds it):
-- * staff_application: a user (the actor) applied for a role, to every host.
-- * application_accepted / application_rejected: the hosts' verdict, to the applicant.
ALTER TYPE notification_kind ADD VALUE 'staff_application';
ALTER TYPE notification_kind ADD VALUE 'application_accepted';
ALTER TYPE notification_kind ADD VALUE 'application_rejected';

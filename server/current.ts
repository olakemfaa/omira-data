/** Applicants whose form was removed are kept, but they are no longer part of the list or of any number. Restoring the form brings them back. `t` is the table's short name with a dot. */
export const CURRENT = (t = '') => `(${t}form_id IS NULL OR ${t}form_id NOT IN (SELECT id FROM forms WHERE deleted_at IS NOT NULL))`

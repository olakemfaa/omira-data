/** The kinds of company documents, in the order they are shown. */
export const DOC_KINDS = ['Agreement', 'Template', 'Proposal', 'Other'] as const
export type DocKind = (typeof DOC_KINDS)[number]
/** The kind that goes with a name, so nobody has to choose it. A template of an agreement is a template. */
export const docKind = (name: string): DocKind => (/\btemplates?\b|\bblank\b|\bsample\b/i.test(name) ? 'Template' : /\bproposals?\b|\bquotes?\b/i.test(name) ? 'Proposal' : /\bagreements?\b|\bcontracts?\b|\bnda\b|\baddendum\b|\bterms\b/i.test(name) ? 'Agreement' : 'Other')
export const DOC_MB = 50
/** A web page, by its name. */
export const isPage = (name: string | null | undefined) => /\.html?$/i.test(name ?? '')

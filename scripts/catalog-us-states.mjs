// Use ISO 3166-2 for new US entries. Bare ID and MA already mean Indonesia and Morocco.
export const US_POSTAL = Object.freeze([
  'AK', 'AL', 'AR', 'AZ', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA',
  'HI', 'IA', 'ID', 'IL', 'IN', 'KS', 'KY', 'LA', 'MA', 'MD',
  'ME', 'MI', 'MN', 'MO', 'MS', 'MT', 'NC', 'ND', 'NE', 'NH',
  'NJ', 'NM', 'NV', 'NY', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VA', 'VT', 'WA', 'WI', 'WV', 'WY',
]);
export const DOMESTIC_CODES = Object.freeze([
  'AZ', 'CA', 'CO', 'NV', 'UT', ...US_POSTAL.map(code => 'US-' + code),
]);

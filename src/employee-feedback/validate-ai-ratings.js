
// ==========================================
// Validate AI Ratings - v8
// Canonical feedback signatures
// Duplicate prevention
// Usage-aware weighted scoring
// ==========================================

// 1. Retrieve validated feedback

const feedback = $('Validate Employee Feedback')
  .first().json;

// 2. Retrieve previously stored feedback

const existingFeedback = $('Fetch Existing Feedback')
  .all()
  .map(item => item.json);

// 3. Retrieve AI response

const response = $('AI Feedback Analysis').first().json;

let analysis =
  response.output ??
  response.text ??
  response;

if (typeof analysis === 'string') {
  try {
    analysis = JSON.parse(analysis);
  } catch {
    throw new Error('AI returned invalid JSON.');
  }
}

if (
  !analysis ||
  typeof analysis !== 'object' ||
  Array.isArray(analysis)
) {
  throw new Error('Invalid AI response.');
}

// 4. Define rating weights

const RATING_WEIGHTS = {
  performance_rating: 0.30,
  battery_rating: 0.30,
  build_quality_rating: 0.20,
  thermal_rating: 0.20
};

// 5. Helper functions

function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normalizeCode(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function validateObservations(values, field) {

  if (!Array.isArray(values)) {
    throw new Error(`${field} must be an array.`);
  }

  if (values.some(v => typeof v !== 'string')) {
    throw new Error(
      `${field} must contain only strings.`
    );
  }

  return [...new Set(
    values
      .map(v => v.trim())
      .filter(Boolean)
  )];
}

// 6. Validate usage duration

const usageMonths = Number(feedback.usage_months);

if (
  !Number.isInteger(usageMonths) ||
  usageMonths < 0 ||
  usageMonths > 240
) {
  throw new Error('Invalid usage duration.');
}

// 7. Validate original ratings

const ratings = {};

for (const field of Object.keys(RATING_WEIGHTS)) {

  if (
    !Object.prototype.hasOwnProperty.call(
      analysis, field
    )
  ) {
    throw new Error(`Missing AI field: ${field}`);
  }

  const value = analysis[field];

  if (value === null) {
    ratings[field] = null;
    continue;
  }

  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 5
  ) {
    throw new Error(
      `Invalid AI rating for ${field}: ${value}`
    );
  }

  ratings[field] = value;
}

// 8. Validate pros, cons and observations

const pros = validateObservations(
  analysis.pros,
  'pros'
);

const cons = validateObservations(
  analysis.cons,
  'cons'
);

const summary = validateObservations(
  analysis.feedback_summary,
  'feedback_summary'
);

// 9. Generate canonical feedback signature

const observationCodes = [...new Set(

  summary
    .map(normalizeCode)
    .filter(Boolean)

)].sort();

const feedbackSignature =
  observationCodes.join('|');

// 10. Normalize existing stored signatures

function normalizeSignature(value) {

  return [...new Set(

    String(value ?? '')
      .split('|')
      .map(normalizeCode)
      .filter(Boolean)

  )].sort().join('|');
}

// 11. Normalize stored ratings

function parseStoredRating(value) {

  if (
    value === null ||
    value === undefined ||
    String(value).trim() === ''
  ) {
    return null;
  }

  const rating = Number(value);

  if (
    !Number.isInteger(rating) ||
    rating < 1 ||
    rating > 5
  ) {
    return undefined;
  }

  return rating;
}

// 12. Check whether ratings match

function sameRatings(row) {

  return Object.keys(RATING_WEIGHTS)
    .every(field =>

      parseStoredRating(row[field])
        === ratings[field]

    );
}

// 13. Identify uncertain signatures

// Do not automatically reject reviews
// containing unclassified observations.

const uncertainSignature =
  observationCodes.some(code =>

    code.startsWith('OTHER_') ||

    code === 'HARDWARE_FAULT_UNSPECIFIED'

  );

// 14. Check semantic duplicates

let duplicate = null;

if (feedbackSignature && !uncertainSignature) {

  duplicate = existingFeedback.find(row => {

    const sameEmployee =

      normalizeText(row.associate_id) ===

      normalizeText(feedback.employee_id);

    const sameVariant =

      String(row.variant_id ?? '').trim() ===

      String(feedback.variant_id).trim();

    const storedUsage = row.usage_months;

    const sameUsage =

      storedUsage !== null &&

      storedUsage !== undefined &&

      String(storedUsage).trim() !== '' &&

      Number(storedUsage) === usageMonths;

    const validStatus =

      String(row.analysis_status ?? '')
        .trim()
        .toUpperCase() === 'CONFIRMED';

    const storedSignature =
      normalizeSignature(row.feedback_signature);

    const sameSignature =

      storedSignature !== '' &&

      storedSignature === feedbackSignature;

    return (

      sameEmployee &&

      sameVariant &&

      sameUsage &&

      validStatus &&

      sameSignature &&

      sameRatings(row)

    );
  });
}

// 15. Reject matching feedback

if (duplicate) {
  return [
    {
      json: {
        analysis_status: 'DUPLICATE',
        duplicate_type: 'SEMANTIC',
        existing_feedback_id: duplicate.feedback_id,
        message: 'An equivalent laptop experience has already been submitted for this usage duration.'
      }
    }
  ];
}

// 16. Usage-duration adjustment

function getAgeMultipliers(months) {

  if (months <= 18) {
    return { negative: 1.00, positive: 1.00 };
  }

  if (months <= 24) {
    return { negative: 0.85, positive: 1.05 };
  }

  if (months <= 36) {
    return { negative: 0.70, positive: 1.15 };
  }

  if (months <= 48) {
    return { negative: 0.60, positive: 1.25 };
  }

  return { negative: 0.50, positive: 1.30 };
}

const multipliers =
  getAgeMultipliers(usageMonths);

// 17. Calculate weighted overall rating

let weightedSum = 0;
let totalWeight = 0;

for (const [field, weight] of
  Object.entries(RATING_WEIGHTS)) {

  const rating = ratings[field];

  if (rating === null) {
    continue;
  }

  let adjustedRating = rating;

  if (
    field === 'battery_rating' ||
    field === 'build_quality_rating'
  ) {

    const multiplier =

      rating < 3

        ? multipliers.negative

        : multipliers.positive;

    adjustedRating = clamp(

      3 + (rating - 3) * multiplier,

      1,

      5
    );
  }

  weightedSum += adjustedRating * weight;

  totalWeight += weight;
}

const overallRating =

  totalWeight > 0

    ? Number(
        (weightedSum / totalWeight).toFixed(2)
      )

    : null;

// 18. Determine analysis status

const analysisStatus =

  totalWeight > 0

    ? 'CONFIRMED'

    : 'INSUFFICIENT_FEEDBACK';

// 19. Prepare Google Sheets record

return [
  {
    json: {

      feedback_id: feedback.feedback_id,

      associate_id: feedback.employee_id,

      variant_id: feedback.variant_id,

      usage_months: usageMonths,

      comments: feedback.comments,

      performance_rating:
        ratings.performance_rating,

      battery_rating:
        ratings.battery_rating,

      build_quality_rating:
        ratings.build_quality_rating,

      thermal_rating:
        ratings.thermal_rating,

      overall_rating: overallRating,

      pros: pros.join('; '),

      cons: cons.join('; '),

      analysis_status: analysisStatus,

      langsmith_run_id:$('Prepare LangSmith Trace').first().json._trace_id,

      submitted_at: feedback.submitted_at,

      feedback_signature: feedbackSignature

    }
  }
];

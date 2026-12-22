
// ==========================================
// Dynamic Feedback Scoring Engine
// Vendor Intelligence Platform
//
// Features:
// - Weighted aspect ratings
// - Usage-duration adjustment
// - Exact duplicate detection
// - Canonical signature duplicate detection
// - Latest review per employee and variant
// - Bayesian scoring
// - Recency weighting
// - Evidence confidence
// ==========================================


// 1. Retrieve Google Sheets data

const configRows = $('Fetch Scoring Config')
  .all().map(item => item.json);

const quotations = $('Fetch Asset Quotations')
  .all().map(item => item.json);

const feedbackRows = $('Fetch Associate Feedback')
  .all().map(item => item.json);


// 2. Prepare scoring configuration

const config = Object.fromEntries(
  configRows
    .filter(row => row.parameter)
    .map(row => [
      String(row.parameter).trim(),
      row.value
    ])
);

function getNumber(key, min, max) {

  const raw = config[key];

  if (
    raw === undefined ||
    raw === null ||
    String(raw).trim() === ''
  ) {
    throw new Error(
      `Missing scoring parameter: ${key}`
    );
  }

  const value = Number(raw);

  if (
    !Number.isFinite(value) ||
    value < min ||
    value > max
  ) {
    throw new Error(
      `Invalid scoring parameter: ${key}`
    );
  }

  return value;
}


// 3. Load configuration parameters

const PRIOR_RATING = getNumber(
  'feedback_prior_rating', 1, 5
);

const PRIOR_STRENGTH = getNumber(
  'feedback_prior_strength', 0.001, Infinity
);

const HALF_LIFE_DAYS = getNumber(
  'feedback_half_life_days', 0.001, Infinity
);

const CONFIDENCE_SCALE = getNumber(
  'feedback_confidence_scale', 0.001, Infinity
);

const MODERATE_THRESHOLD = getNumber(
  'confidence_moderate_threshold', 0, 100
);

const HIGH_THRESHOLD = getNumber(
  'confidence_high_threshold', 0, 100
);

if (MODERATE_THRESHOLD >= HIGH_THRESHOLD) {
  throw new Error(
    'Invalid confidence thresholds.'
  );
}

const SCORING_VERSION = 'v7';

if (
  String(config.scoring_version ?? '').trim()
    !== SCORING_VERSION
) {
  throw new Error(
    'Scoring configuration version mismatch. ' +
    'Expected v7.'
  );
}

const NOW = new Date();

const DAY_MS = 24 * 60 * 60 * 1000;


// 4. Define weighted rating methodology

const RATING_WEIGHTS = {
  performance_rating: 0.30,
  battery_rating: 0.30,
  build_quality_rating: 0.20,
  thermal_rating: 0.20
};


// 5. Helper functions

function round(value, decimals = 2) {
  return Number(value.toFixed(decimals));
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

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

function normalizeSignature(value) {

  return [...new Set(

    String(value ?? '')
      .split('|')
      .map(normalizeCode)
      .filter(Boolean)

  )].sort().join('|');
}


// 6. Usage-duration adjustment multipliers

function getAgeMultipliers(months) {

  if (months <= 18) {
    return {
      negative: 1.00,
      positive: 1.00
    };
  }

  if (months <= 24) {
    return {
      negative: 0.85,
      positive: 1.05
    };
  }

  if (months <= 36) {
    return {
      negative: 0.70,
      positive: 1.15
    };
  }

  if (months <= 48) {
    return {
      negative: 0.60,
      positive: 1.25
    };
  }

  return {
    negative: 0.50,
    positive: 1.30
  };
}


// 7. Validate usage duration

function parseUsageMonths(value) {

  if (
    value === null ||
    value === undefined ||
    String(value).trim() === ''
  ) {
    return null;
  }

  const months = Number(value);

  if (
    !Number.isInteger(months) ||
    months < 0 ||
    months > 240
  ) {
    return null;
  }

  return months;
}


// 8. Validate individual ratings

function parseRatings(row) {

  const ratings = {};

  for (const field of
    Object.keys(RATING_WEIGHTS)) {

    const raw = row[field];

    if (
      raw === null ||
      raw === undefined ||
      String(raw).trim() === ''
    ) {

      ratings[field] = null;

      continue;
    }

    const rating = Number(raw);

    if (
      !Number.isInteger(rating) ||
      rating < 1 ||
      rating > 5
    ) {
      return null;
    }

    ratings[field] = rating;
  }

  return ratings;
}


// 9. Calculate age-adjusted overall rating

function calculateOverallRating(
  ratings,
  usageMonths
) {

  const multipliers =
    getAgeMultipliers(usageMonths);

  let weightedSum = 0;
  let totalWeight = 0;

  for (const [field, weight] of
    Object.entries(RATING_WEIGHTS)) {

    const rating = ratings[field];

    // Exclude unmentioned aspects

    if (rating === null) {
      continue;
    }

    let adjustedRating = rating;

    // Age adjustment applies only to
    // battery and build quality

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

  if (totalWeight === 0) {
    return null;
  }

  return round(
    weightedSum / totalWeight,
    2
  );
}


// 10. Retrieve unique laptop variants

const variantIds = new Set(

  quotations

    .filter(row =>

      String(row.asset_type ?? '')
        .trim()
        .toLowerCase() === 'laptop'

    )

    .map(row =>

      String(row.variant_id ?? '').trim()

    )

    .filter(Boolean)
);

if (variantIds.size === 0) {

  throw new Error(
    'No laptop variants found.'
  );
}


// 11. Validate historical feedback

const validFeedback = [];

for (const row of feedbackRows) {

  const associateId =
    normalizeText(row.associate_id);

  const variantId = String(
    row.variant_id ?? ''
  ).trim();

  const status = String(
    row.analysis_status ?? ''
  ).trim().toUpperCase();

  if (
    !associateId ||
    !variantIds.has(variantId) ||
    status !== 'CONFIRMED'
  ) {
    continue;
  }

  const usageMonths =
    parseUsageMonths(row.usage_months);

  if (usageMonths === null) {
    continue;
  }

  const ratings = parseRatings(row);

  if (ratings === null) {
    continue;
  }

  const rating = calculateOverallRating(
    ratings,
    usageMonths
  );

  if (rating === null) {
    continue;
  }

  const timestamp = new Date(
    row.submitted_at ?? ''
  ).getTime();

  if (
    !Number.isFinite(timestamp) ||
    timestamp > NOW.getTime()
  ) {
    continue;
  }

  const signature =
    normalizeSignature(
      row.feedback_signature
    );

  const signatureCodes =
    signature.split('|').filter(Boolean);

  // Uncertain signatures must not be used
  // for automatic semantic rejection.

  const reliableSignature =

    signature !== '' &&

    !signatureCodes.some(code =>

      code.startsWith('OTHER_') ||

      code === 'HARDWARE_FAULT_UNSPECIFIED'

    );

  validFeedback.push({

    feedback_id:
      String(row.feedback_id ?? ''),

    associate_id: associateId,

    variant_id: variantId,

    usage_months: usageMonths,

    comments: normalizeText(row.comments),

    ratings,

    rating,

    signature,

    reliable_signature: reliableSignature,

    timestamp

  });
}


// 12. Sort feedback chronologically

// Oldest first prevents duplicate submissions
// from artificially refreshing review recency.

validFeedback.sort(
  (a, b) => a.timestamp - b.timestamp
);


// 13. Remove historical duplicates

const seenExactDuplicates = new Set();

const seenSemanticDuplicates = new Set();

const latestFeedback = new Map();

for (const review of validFeedback) {

  // Identity scope

  const identity = [

    review.associate_id,

    review.variant_id,

    review.usage_months

  ];

  // Exact normalized text comparison

  const exactKey = JSON.stringify([

    ...identity,

    review.comments

  ]);

  const exactDuplicate =

    review.comments !== '' &&

    seenExactDuplicates.has(exactKey);

  // Canonical signature comparison

  const semanticKey = JSON.stringify([

    ...identity,

    review.signature,

    review.ratings.performance_rating,

    review.ratings.battery_rating,

    review.ratings.build_quality_rating,

    review.ratings.thermal_rating

  ]);

  const semanticDuplicate =

    review.reliable_signature &&

    seenSemanticDuplicates.has(semanticKey);

  // Ignore duplicates completely

  if (exactDuplicate || semanticDuplicate) {
    continue;
  }

  // Register unique feedback

  if (review.comments !== '') {
    seenExactDuplicates.add(exactKey);
  }

  if (review.reliable_signature) {
    seenSemanticDuplicates.add(semanticKey);
  }

  // Retain latest unique review
  // per employee and laptop variant

  const employeeVariantKey = JSON.stringify([

    review.associate_id,

    review.variant_id

  ]);

  const previous =
    latestFeedback.get(employeeVariantKey);

  if (
    !previous ||
    review.timestamp >= previous.timestamp
  ) {

    latestFeedback.set(
      employeeVariantKey,
      review
    );
  }
}


// 14. Group feedback by laptop variant

const groupedFeedback = new Map();

for (const variantId of variantIds) {

  groupedFeedback.set(variantId, []);
}

for (const review of latestFeedback.values()) {

  groupedFeedback
    .get(review.variant_id)
    .push(review);
}


// 15. Calculate feedback scores

const results = [];

for (const variantId of
  [...variantIds].sort()) {

  const reviews =
    groupedFeedback.get(variantId) || [];

  const totalReviews = reviews.length;

  let positiveReviews = 0;
  let neutralReviews = 0;
  let negativeReviews = 0;

  let rawRatingSum = 0;
  let weightedRatingSum = 0;
  let effectiveReviewCount = 0;

  let latestReviewTimestamp = null;
 const aspects=Object.fromEntries(Object.keys(RATING_WEIGHTS).map(k=>[k,{sum:0,weight:0}]));


  // 16. Apply sentiment and recency weighting

  for (const review of reviews) {

    const rating = review.rating;

    rawRatingSum += rating;

    if (rating >= 4) {

      positiveReviews++;

    } else if (rating <= 2) {

      negativeReviews++;

    } else {

      neutralReviews++;
    }

    // Review recency is different from
    // laptop usage duration.

    const ageDays = Math.max(

      0,

      (NOW.getTime() - review.timestamp)
        / DAY_MS
    );

    const recencyWeight = Math.pow(

      2,

      -ageDays / HALF_LIFE_DAYS
    );

    for(const [k,v] of Object.entries(review.ratings)){if(v!==null){aspects[k].sum+=v*recencyWeight;aspects[k].weight+=recencyWeight;}}
    weightedRatingSum +=

      rating * recencyWeight;

    effectiveReviewCount +=

      recencyWeight;

    if (
      latestReviewTimestamp === null ||
      review.timestamp > latestReviewTimestamp
    ) {

      latestReviewTimestamp =
        review.timestamp;
    }
  }


  // 17. Calculate average adjusted rating

  const averageRating =

    totalReviews > 0

      ? rawRatingSum / totalReviews

      : null;


  // 18. Bayesian weighted rating

  const bayesianRating =

    (
      weightedRatingSum +

      PRIOR_RATING * PRIOR_STRENGTH
    )

    /

    (
      effectiveReviewCount +

      PRIOR_STRENGTH
    );


  // 19. Normalize rating to 0-100

  const feedbackScore = clamp(

    ((bayesianRating - 1) / 4) * 100,

    0,

    100
  );


  // 20. Calculate evidence confidence

  const confidenceScore = clamp(

    100 * (

      1 - Math.exp(

        -effectiveReviewCount /
        CONFIDENCE_SCALE
      )
    ),

    0,

    100
  );


  // 21. Determine confidence level

  let feedbackConfidence = 'NONE';

  if (totalReviews > 0) {

    if (confidenceScore >= HIGH_THRESHOLD) {

      feedbackConfidence = 'HIGH';

    } else if (
      confidenceScore >= MODERATE_THRESHOLD
    ) {

      feedbackConfidence = 'MODERATE';

    } else {

      feedbackConfidence = 'LOW';
    }
  }


  // 22. Prepare Google Sheets output

  results.push({

    json: {

      variant_id: variantId,
      ...Object.fromEntries(Object.entries(aspects).map(([k,v])=>['average_'+k,v.weight>0?round(v.sum/v.weight,2):''])),
      total_reviews: totalReviews,

      positive_reviews: positiveReviews,

      neutral_reviews: neutralReviews,

      negative_reviews: negativeReviews,

      average_rating:

        averageRating === null

          ? null

          : round(averageRating, 2),

      feedback_score:

        totalReviews === 0 ? 100 : round(feedbackScore, 2),

      updated_at:

        NOW.toISOString(),

      feedback_confidence:

        feedbackConfidence,

      effective_review_count:

        round(effectiveReviewCount, 4),

      confidence_score:

        round(confidenceScore, 2),

      latest_review_at:

        latestReviewTimestamp === null

          ? null

          : new Date(
              latestReviewTimestamp
            ).toISOString(),

      scoring_version:

        SCORING_VERSION
    }
  });
}


// 23. Return one item per laptop variant

return results;

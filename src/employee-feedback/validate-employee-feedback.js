
// ==========================================
// Employee Feedback Validation
// Vendor Intelligence Platform
// Exact duplicate prevention
// ==========================================

// 1. Retrieve submitted form data

const form = $('Employee Feedback Form')
  .first().json;

// 2. Retrieve laptop quotations explicitly

const quotations = $('Fetch Asset Quotations')
  .all()
  .map(item => item.json);

// 3. Retrieve existing employee feedback

const existingFeedback = $('Fetch Existing Feedback')
  .all()
  .map(item => item.json);

// 4. Extract form attributes

const employeeId = String(
  form['Employee ID'] ?? ''
).trim();

const laptopSelection = String(
  form['Laptop Configuration'] ?? ''
).trim();

const rawMonths =
  form['Usage Duration (Months)'];

const usageMonths = Number(rawMonths);

const comments = String(
  form['Usage Experience'] ?? ''
).trim();

// 5. Validate employee ID

if (!employeeId) {
  throw new Error('Employee ID is required.');
}

if (!/^[a-zA-Z0-9_-]{1,30}$/.test(employeeId)) {
  throw new Error('Invalid Employee ID.');
}

// 6. Extract laptop variant ID

const match = laptopSelection.match(
  /\[(VAR\d+)\]$/
);

if (!match) {
  throw new Error('Invalid laptop selection.');
}

const variantId = match[1];

// 7. Validate laptop against quotations

const laptop = quotations.find(row =>

  String(row.variant_id ?? '').trim()
    === variantId &&

  String(row.asset_type ?? '')
    .trim()
    .toLowerCase() === 'laptop'

);

if (!laptop) {
  throw new Error(
    `Selected laptop ${variantId} does not exist in the database.`
  );
}

// 8. Validate usage duration

if (
  rawMonths === null ||
  rawMonths === undefined ||
  String(rawMonths).trim() === '' ||
  !Number.isInteger(usageMonths) ||
  usageMonths < 0 ||
  usageMonths > 240
) {
  throw new Error(
    'Usage duration must be between 0 and 240 months.'
  );
}

// 9. Validate written feedback

if (comments.length < 10) {
  throw new Error(
    'Please provide a more detailed laptop experience.'
  );
}

if (comments.length > 5000) {
  throw new Error(
    'Feedback must not exceed 5000 characters.'
  );
}

// 10. Normalize text for duplicate comparison

function normalizeText(value) {

  return String(value ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

// 11. Check for exact duplicate feedback

const duplicate = existingFeedback.find(row => {

  const sameEmployee =
    normalizeText(row.associate_id) ===
    normalizeText(employeeId);

  const sameVariant =
    String(row.variant_id ?? '').trim()
      === variantId;

  const storedUsage = row.usage_months;

  const sameUsage =
    storedUsage !== null &&
    storedUsage !== undefined &&
    String(storedUsage).trim() !== '' &&
    Number(storedUsage) === usageMonths;

  const sameComments =
    normalizeText(row.comments) ===
    normalizeText(comments);

  return (
    sameEmployee &&
    sameVariant &&
    sameUsage &&
    sameComments
  );
});

// 12. Reject exact duplicates before AI

if (duplicate) {
  return [
    {
      json: {
        validation_status: 'DUPLICATE',
        duplicate_type: 'EXACT',
        existing_feedback_id: duplicate.feedback_id,
        message: 'You have already submitted the same feedback for this laptop and usage duration.'
      }
    }
  ];
}

// 13. Validate submission timestamp

const submittedAt = new Date(
  form.submittedAt ?? new Date().toISOString()
);

if (
  !Number.isFinite(submittedAt.getTime()) ||
  submittedAt.getTime() > Date.now()
) {
  throw new Error(
    'Invalid submission timestamp.'
  );
}

// 14. Generate feedback ID

const feedbackId = `FB-${$execution.id}`;

// 15. Return validated feedback

return [
  {
    json: {

      feedback_id: feedbackId,

      employee_id: employeeId,

      variant_id: variantId,

      brand: laptop.brand,

      model: laptop.model,

      processor: laptop.processor,

      ram_gb: Number(laptop.ram_gb),

      storage_gb: Number(laptop.storage_gb),

      usage_months: usageMonths,

      comments: comments,

      validation_status: 'VALIDATED',

      submitted_at: submittedAt.toISOString()
    }
  }
];

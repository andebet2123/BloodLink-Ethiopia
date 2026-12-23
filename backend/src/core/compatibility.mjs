/**
 * BloodLink Ethiopia — Lookup-Table Blood Compatibility Matrix
 * Mirrors the PostgreSQL `blood_compatibility` table exactly.
 * NO hardcoded if/else chains for ABO/Rh matching.
 */

export const BLOOD_TYPES = Object.freeze(['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+']);
export const COMPONENT_TYPES = Object.freeze(['WHOLE_BLOOD', 'RBC', 'PLATELETS', 'PLASMA', 'CRYOPRECIPITATE']);

const RBC_ROWS = {
  'O-': ['O-'],
  'O+': ['O+', 'O-'],
  'A-': ['A-', 'O-'],
  'A+': ['A+', 'A-', 'O+', 'O-'],
  'B-': ['B-', 'O-'],
  'B+': ['B+', 'B-', 'O+', 'O-'],
  'AB-': ['AB-', 'A-', 'B-', 'O-'],
  'AB+': ['AB+', 'AB-', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-'],
};

const PLASMA_ROWS = {
  'AB+': ['AB+', 'AB-'],
  'AB-': ['AB-', 'AB+'],
  'A+': ['A+', 'AB+', 'A-', 'AB-'],
  'A-': ['A-', 'AB-', 'A+', 'AB+'],
  'B+': ['B+', 'AB+', 'B-', 'AB-'],
  'B-': ['B-', 'AB-', 'B+', 'AB+'],
  'O+': ['O+', 'A+', 'B+', 'AB+'],
  'O-': ['O-', 'A-', 'B-', 'AB-'],
};

const PLATELETS_ROWS = {
  'O-': ['O-'],
  'O+': ['O+', 'O-'],
  'A-': ['A-', 'O-'],
  'A+': ['A+', 'A-', 'O+', 'O-'],
  'B-': ['B-', 'O-'],
  'B+': ['B+', 'B-', 'O+', 'O-'],
  'AB-': ['AB-', 'A-', 'B-', 'O-'],
  'AB+': ['AB+', 'AB-', 'A+', 'B+', 'O+', 'O-'],
};

function expandRows(componentType, mapping) {
  const rows = [];
  for (const [recipientBloodType, donors] of Object.entries(mapping)) {
    donors.forEach((donorBloodType, idx) => {
      rows.push({
        recipientBloodType,
        donorBloodType,
        componentType,
        isCompatible: true,
        priorityRank: idx + 1,
      });
    });
  }
  return rows;
}

export const BLOOD_COMPATIBILITY_TABLE = Object.freeze([
  ...expandRows('RBC', RBC_ROWS),
  ...expandRows('WHOLE_BLOOD', RBC_ROWS),
  ...expandRows('PLASMA', PLASMA_ROWS),
  ...expandRows('PLATELETS', PLATELETS_ROWS),
  ...expandRows('CRYOPRECIPITATE', PLASMA_ROWS),
]);

export class BloodCompatibilityRepository {
  constructor(rows = BLOOD_COMPATIBILITY_TABLE) {
    this.rows = rows;
  }

  /**
   * Returns ordered compatible donor blood types [{ donorBloodType, priorityRank }]
   */
  getCompatibleDonorTypes(recipientBloodType, componentType = 'RBC') {
    return this.rows
      .filter(
        (row) =>
          row.recipientBloodType === recipientBloodType &&
          row.componentType === componentType &&
          row.isCompatible === true,
      )
      .sort((a, b) => a.priorityRank - b.priorityRank)
      .map(({ donorBloodType, priorityRank }) => ({ donorBloodType, priorityRank }));
  }

  getPriorityRank(recipientBloodType, donorBloodType, componentType = 'RBC') {
    const match = this.rows.find(
      (row) =>
        row.recipientBloodType === recipientBloodType &&
        row.donorBloodType === donorBloodType &&
        row.componentType === componentType &&
        row.isCompatible === true,
    );
    return match ? match.priorityRank : null;
  }

  isCompatible(recipientBloodType, donorBloodType, componentType = 'RBC') {
    return this.getPriorityRank(recipientBloodType, donorBloodType, componentType) !== null;
  }
}

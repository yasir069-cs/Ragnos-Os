import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import {
  buildMembersExportPayload,
  normalizeImportedMemberRows,
  parseDelimitedText,
  parseJsonMemberRows,
  parseOracleSqlInserts,
  parseXmlMemberRows,
} from './memberImportExport';
import type { Member, MembershipPlan } from '../types/ragnos';

const SAMPLE_PLANS: MembershipPlan[] = [
  {
    id: 'plan-1m',
    nameEn: '1 Month Special (+1 Week Free)',
    nameAr: 'اشتراك شهر (+ أسبوع مجاني)',
    durationDays: 37,
    priceKwd: 40,
    freezeDaysAllowed: 7,
    genderEligibility: 'both',
    featuresEn: [],
    featuresAr: [],
    isActive: true,
  },
];

const EXISTING_MEMBERS: Member[] = [
  {
    id: 'mem-1',
    memberCode: '1001',
    fullNameEn: 'Fahad Al-Mutairi',
    fullNameAr: 'فهد المطيري',
    phone: '+965 99112233',
    civilId: '294051200812',
    address: 'Salmiya',
    nationality: 'Kuwaiti',
    gender: 'men',
    emergencyContact: '+965 99112233',
    planId: 'plan-1m',
    startDate: '2026-11-01',
    endDate: '2026-12-08',
    status: 'active',
    freezeDaysUsed: 0,
    createdAt: '2026-11-01',
  },
];

test('parseOracleSqlInserts parses multi-row Oracle 26ai INSERT backup with TO_DATE and escaped quotes', () => {
  const sql = `
    SET DEFINE OFF;
    INSERT INTO "RAGNOS_APP"."MEMBERS" ("ID", "MEMBER_CODE", "FULL_NAME_EN", "FULL_NAME_AR", "PHONE", "CIVIL_ID", "GENDER", "START_DATE", "END_DATE", "STATUS")
    VALUES ('m-old-1', '1005', 'Nasser O''Connor', 'ناصر اوكونور', '99887766', '295010112345', 'men', TO_DATE('2026-11-10', 'YYYY-MM-DD'), DATE '2026-12-17', 'active');
    INSERT INTO members (member_code, full_name_en, phone, civil_id, gender, status)
    VALUES ('1001', 'Fahad Existing', '99112233', '294051200812', 'men', 'active');
    COMMIT;
  `;

  const raw = parseOracleSqlInserts(sql);
  assert.equal(raw.length, 2);
  assert.equal(raw[0].FULL_NAME_EN, "Nasser O'Connor");
  assert.equal(raw[0].START_DATE, '2026-11-10');

  const normalized = normalizeImportedMemberRows(raw, {
    existingMembers: EXISTING_MEMBERS,
    plans: SAMPLE_PLANS,
    todayIso: '2026-11-20',
  });
  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].isDuplicate, false);
  assert.equal(normalized[0].member.memberCode, '1005');
  assert.equal(normalized[0].member.phone, '+965 99887766');
  assert.equal(normalized[1].isDuplicate, true);
  assert.equal(normalized[1].matchedExistingId, 'mem-1');
});

test('parseDelimitedText handles UTF-8 BOM CSV and TSV exports accurately', () => {
  const csv = '\uFEFFMEMBER_CODE,FULL_NAME_EN,FULL_NAME_AR,PHONE,CIVIL_ID,GENDER\r\n1009,"Ali, Al-Sabah",علي الصباح,66554433,298030300112,men';
  const rows = parseDelimitedText(csv, ',');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].FULL_NAME_EN, 'Ali, Al-Sabah');

  const tsv = 'MEMBER_CODE\tFULL_NAME_EN\tPHONE\tCIVIL_ID\n1010\tSara Al-Kandari\t55443322\t299040400221';
  const tsvRows = parseDelimitedText(tsv, '\t');
  assert.equal(tsvRows.length, 1);
  const norm = normalizeImportedMemberRows(tsvRows, {
    existingMembers: EXISTING_MEMBERS,
    plans: SAMPLE_PLANS,
    todayIso: '2026-11-20',
  });
  assert.equal(norm[0].member.memberCode, '1010');
  assert.equal(norm[0].member.civilId, '299040400221');
});

test('parseJsonMemberRows and parseXmlMemberRows support Oracle ORDS/XML formats', () => {
  const jsonText = JSON.stringify({
    items: [
      {
        member_code: '1012',
        full_name_en: 'Hamad Al-Ajmi',
        phone: '+965 99441122',
        civil_id: '291020200991',
      },
    ],
  });
  assert.equal(parseJsonMemberRows(jsonText).length, 1);

  const xmlText = `<?xml version="1.0" encoding="UTF-8"?>
  <ROWSET>
    <ROW>
      <MEMBER_CODE>1015</MEMBER_CODE>
      <FULL_NAME_EN>Dalal Al-Rashid</FULL_NAME_EN>
      <PHONE>66778899</PHONE>
      <CIVIL_ID>297050500881</CIVIL_ID>
      <GENDER>women</GENDER>
    </ROW>
  </ROWSET>`;
  const xmlRows = parseXmlMemberRows(xmlText);
  assert.equal(xmlRows.length, 1);
  assert.equal(xmlRows[0].GENDER, 'women');
});

test('buildMembersExportPayload exports xlsx, sql, csv, json, xml, and tsv cleanly', () => {
  for (const fmt of ['xlsx', 'sql', 'csv', 'json', 'xml', 'tsv'] as const) {
    const out = buildMembersExportPayload(EXISTING_MEMBERS, SAMPLE_PLANS, fmt);
    assert.ok(out.filename.endsWith(`.${fmt}`));
    if (fmt === 'xlsx') {
      assert.ok(out.content instanceof Uint8Array);
      const wb = XLSX.read(out.content, { type: 'array' });
      const sheetRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]]);
      assert.equal(sheetRows.length, 1);
      assert.equal(String(sheetRows[0].MEMBER_CODE), '1001');
    } else if (fmt === 'sql') {
      assert.ok(typeof out.content === 'string');
      assert.ok(out.content.includes('INSERT INTO members'));
      assert.equal(parseOracleSqlInserts(out.content).length, 1);
    } else if (fmt === 'xml') {
      assert.ok(typeof out.content === 'string');
      assert.equal(parseXmlMemberRows(out.content).length, 1);
    } else if (fmt === 'json') {
      assert.ok(typeof out.content === 'string');
      assert.equal(parseJsonMemberRows(out.content).length, 1);
    }
  }
});

test('normalizeImportedMemberRows strips prototype-pollution keys and handles CSV formula prefix round-trip', () => {
  const maliciousPayload = JSON.parse(
    '[{"__proto__":{"polluted":"yes"},"constructor":{"evil":true},"prototype":{"bad":1},"FULL_NAME_EN":"Tariq Al-enzi","PHONE":"+965 99123455","CIVIL_ID":"295020200112"}]'
  ) as Record<string, unknown>[];

  const normalizedFromMalicious = normalizeImportedMemberRows(maliciousPayload, {
    existingMembers: EXISTING_MEMBERS,
    plans: SAMPLE_PLANS,
    todayIso: '2026-11-20',
  });
  assert.equal(normalizedFromMalicious.length, 1);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
  assert.equal(normalizedFromMalicious[0].member.fullNameEn, 'Tariq Al-enzi');

  // Round-trip CSV export -> import with '+' phone & formula-like name
  const formulaMember: Member = {
    ...EXISTING_MEMBERS[0],
    id: 'mem-formula',
    memberCode: '1088',
    fullNameEn: '=FormulaName',
    phone: '+965 98765432',
    civilId: '296060600112',
  };
  const csvOut = buildMembersExportPayload([formulaMember], SAMPLE_PLANS, 'csv');
  assert.ok(typeof csvOut.content === 'string');
  assert.ok(csvOut.content.includes("'=FormulaName"));
  assert.ok(csvOut.content.includes("'+965 98765432"));

  const parsedCsv = parseDelimitedText(csvOut.content, ',');
  const reimported = normalizeImportedMemberRows(parsedCsv, {
    existingMembers: EXISTING_MEMBERS,
    plans: SAMPLE_PLANS,
    todayIso: '2026-11-20',
  });
  assert.equal(reimported.length, 1);
  assert.equal(reimported[0].member.fullNameEn, '=FormulaName');
  assert.equal(reimported[0].member.phone, '+965 98765432');
});

test('TSV export neutralizes formula triggers and parseJsonMemberRows strips __proto__ recursively', () => {
  const dangerousMembers: Member[] = [
    {
      ...EXISTING_MEMBERS[0],
      id: 'mem-danger-1',
      memberCode: '1090',
      fullNameEn: '=CMD()',
      address: '+1+1',
      nationality: '-2+2',
      occupation: '@SUM(A1:A2)',
    },
  ];
  const tsvOut = buildMembersExportPayload(dangerousMembers, SAMPLE_PLANS, 'tsv');
  assert.ok(typeof tsvOut.content === 'string');
  assert.ok(tsvOut.content.includes("'=CMD()"));
  assert.ok(tsvOut.content.includes("'+1+1"));
  assert.ok(tsvOut.content.includes("'-2+2"));
  assert.ok(tsvOut.content.includes("'@SUM(A1:A2)"));

  const rawJson =
    '[{"FULL_NAME_EN":"Safe Member","PHONE":"99881122","__proto__":{"pollutedNested":"bad"},"meta":{"constructor":{"evil":1}}}]';
  const parsed = parseJsonMemberRows(rawJson);
  assert.equal(parsed.length, 1);
  assert.equal(({} as Record<string, unknown>).pollutedNested, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(parsed[0], '__proto__'), false);
});


test('an exported admission-only member keeps its empty plan on import', () => {
  const member: Member = {
    ...EXISTING_MEMBERS[0],
    planId: '',
    endDate: EXISTING_MEMBERS[0].startDate,
    status: 'expired',
  };
  const csv = buildMembersExportPayload([member], SAMPLE_PLANS, 'csv').content;
  assert.equal(typeof csv, 'string');
  const [row] = normalizeImportedMemberRows(parseDelimitedText(String(csv), ','), {
    existingMembers: [], plans: SAMPLE_PLANS, todayIso: member.startDate,
  });
  assert.equal(row.member.planId, '');
  assert.equal(row.member.status, 'expired');
  assert.equal(row.member.endDate, member.startDate);
});

-- Run as the schema owner before upgrading the Express service.
-- Historic rows default to 0 because their original stock postings cannot be inferred.
DECLARE
  existing_column NUMBER;
BEGIN
  SELECT COUNT(*) INTO existing_column
    FROM user_tab_columns
    WHERE table_name = 'RECEIPTS' AND column_name = 'INVENTORY_POSTED';

  IF existing_column = 0 THEN
    EXECUTE IMMEDIATE
      'ALTER TABLE receipts ADD (inventory_posted NUMBER(1) DEFAULT 0 NOT NULL '
      || 'CONSTRAINT ck_receipts_inventory_posted CHECK (inventory_posted IN (0, 1)))';
  END IF;
END;
/

-- Identify the card brand on the KNET portion of a receipt. Existing receipts stay unclassified.
WHENEVER SQLERROR EXIT SQL.SQLCODE

DECLARE
  column_exists NUMBER;
  constraint_exists NUMBER;
BEGIN
  SELECT COUNT(*) INTO column_exists FROM user_tab_columns
    WHERE table_name = 'RECEIPTS' AND column_name = 'KNET_CARD_BRAND';
  IF column_exists = 0 THEN
    EXECUTE IMMEDIATE 'ALTER TABLE receipts ADD (knet_card_brand VARCHAR2(12 CHAR))';
  END IF;
  SELECT COUNT(*) INTO constraint_exists FROM user_constraints
    WHERE table_name = 'RECEIPTS' AND constraint_name = 'CK_RECEIPT_KNET_CARD';
  IF constraint_exists = 0 THEN
    EXECUTE IMMEDIATE 'ALTER TABLE receipts ADD CONSTRAINT ck_receipt_knet_card CHECK (knet_card_brand IS NULL OR (knet_card_brand IN (''mastercard'', ''visa'') AND knet_kwd > 0))';
  END IF;
END;
/

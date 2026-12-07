ALTER TABLE "doc_chunks" ADD COLUMN "embedding_model" text;--> statement-breakpoint
-- 지금까지 저장된 조각은 전부 gemini-embedding-2 로 만들었다(GEMINI_EMBEDDING_MODEL, 07-DECISIONS 178).
UPDATE "doc_chunks" SET "embedding_model" = 'gemini-embedding-2' WHERE "embedding_model" IS NULL;

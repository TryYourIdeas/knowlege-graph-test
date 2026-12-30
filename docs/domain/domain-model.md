# Domain model

## Terms

| Term | Meaning |
| --- | --- |
| Document | A file that the user added |
| File copy | The saved content of a document, which the two applications open |
| Chunk | A passage of a document, with a maximum of 2000 characters |
| Entity | A person, organization, place, product, concept, event, technology or other thing |
| Relationship | A connection between two entities that one chunk states |
| Mention | The fact that a chunk refers to an entity |
| Citation | A reference from a statement in an answer to a chunk |
| Grounded answer | An answer with a minimum of one valid citation |

## Graph

`(Document)-[HAS_CHUNK]->(Chunk)-[MENTIONS]->(Entity)-[RELATES_TO]->(Entity)`

A `MENTIONS` item keeps the description that one chunk gives. A `RELATES_TO` item keeps the identifier of its chunk.

## Rules

- Entities with the same normalized name and the same type are one entity.
- A file has one entry, because its path is unique.
- A document has a maximum of one file copy. The copy goes when the document leaves the graph.
- A failed file has no chunks. The next add processes it again.
- When the user removes a document, its chunks, descriptions and relationships go.
- An entity goes when no chunk mentions it.
- Only one ingestion or removal changes the graph at a time.
- A citation is valid only if a tool returned that chunk for the same question.

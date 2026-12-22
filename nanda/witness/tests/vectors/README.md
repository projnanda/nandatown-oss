# Shared vectors

Copied from [dhritimandas/agent-evidence-schema](https://github.com/dhritimandas/agent-evidence-schema)
(Apache-2.0), where the Python reference implementation passes the same files.

- `keys.json`, `cases/`: record vectors (canonical bytes, signatures, strict parsing).
  `cases/07` to `cases/09` come from that repository's PR #1.
- `binding/`: one case per rule or attack in its SPEC, "Binding an outcome report".

Do not edit these files here. Change them in the schema repository, then copy them again:

```
cp <schema-repo>/vectors/keys.json nanda/witness/tests/vectors/
cp <schema-repo>/vectors/cases/*.json nanda/witness/tests/vectors/cases/
cp <schema-repo>/vectors/binding/*.json nanda/witness/tests/vectors/binding/
cargo test -p nanda-witness
```

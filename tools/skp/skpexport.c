// Exportador SKP -> manifesto JSON + geometria binária, via SketchUpAPI (C API) do próprio SketchUp.
// Preserva hierarquia de componentes (instâncias), transformações, materiais e texturas.
// Compilar: ver build.sh
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdbool.h>
#include <stdint.h>

// ---- declarações mínimas da SketchUp C API (sem headers no pacote do app)
typedef struct { void* ptr; } SURef;
typedef SURef SUModelRef, SUEntitiesRef, SUFaceRef, SUGroupRef, SUComponentInstanceRef, SUComponentDefinitionRef,
    SUDrawingElementRef, SULayerRef, SUMaterialRef, SUTextureRef, SUMeshHelperRef, SUTextureWriterRef, SUStringRef, SUEntityRef;
typedef int SUResult;
typedef struct { double x, y, z; } SUPoint3D;
typedef struct { double x, y, z; } SUVector3D;
typedef struct { double values[16]; } SUTransformation;
typedef struct { unsigned char red, green, blue, alpha; } SUColor;

void SUInitialize(void);
void SUTerminate(void);
SUResult SUModelCreateFromFile(SUModelRef*, const char*);
SUResult SUModelRelease(SUModelRef*);
SUResult SUModelGetEntities(SUModelRef, SUEntitiesRef*);
SUResult SUEntitiesGetNumFaces(SUEntitiesRef, size_t*);
SUResult SUEntitiesGetFaces(SUEntitiesRef, size_t, SUFaceRef[], size_t*);
SUResult SUEntitiesGetNumGroups(SUEntitiesRef, size_t*);
SUResult SUEntitiesGetGroups(SUEntitiesRef, size_t, SUGroupRef[], size_t*);
SUResult SUEntitiesGetNumInstances(SUEntitiesRef, size_t*);
SUResult SUEntitiesGetInstances(SUEntitiesRef, size_t, SUComponentInstanceRef[], size_t*);
SUResult SUGroupGetDefinition(SUGroupRef, SUComponentDefinitionRef*);
SUResult SUGroupGetTransform(SUGroupRef, SUTransformation*);
SUResult SUComponentInstanceGetDefinition(SUComponentInstanceRef, SUComponentDefinitionRef*);
SUResult SUComponentInstanceGetTransform(SUComponentInstanceRef, SUTransformation*);
SUResult SUComponentDefinitionGetEntities(SUComponentDefinitionRef, SUEntitiesRef*);
SUResult SUComponentDefinitionGetName(SUComponentDefinitionRef, SUStringRef*);
SUDrawingElementRef SUFaceToDrawingElement(SUFaceRef);
SUDrawingElementRef SUGroupToDrawingElement(SUGroupRef);
SUDrawingElementRef SUComponentInstanceToDrawingElement(SUComponentInstanceRef);
SUEntityRef SUFaceToEntity(SUFaceRef);
SUResult SUDrawingElementGetHidden(SUDrawingElementRef, bool*);
SUResult SUDrawingElementGetLayer(SUDrawingElementRef, SULayerRef*);
SUResult SUDrawingElementGetMaterial(SUDrawingElementRef, SUMaterialRef*);
SUResult SULayerGetVisibility(SULayerRef, bool*);
SUResult SULayerGetName(SULayerRef, SUStringRef*);
SUResult SUFaceGetFrontMaterial(SUFaceRef, SUMaterialRef*);
SUResult SUFaceGetBackMaterial(SUFaceRef, SUMaterialRef*);
SUResult SUMaterialGetName(SUMaterialRef, SUStringRef*);
SUResult SUMaterialGetColor(SUMaterialRef, SUColor*);
SUResult SUMaterialGetTexture(SUMaterialRef, SUTextureRef*);
SUResult SUMaterialGetOpacity(SUMaterialRef, double*);
SUResult SUMaterialGetUseOpacity(SUMaterialRef, bool*);
SUResult SUTextureGetDimensions(SUTextureRef, size_t*, size_t*, double*, double*);
SUResult SUMeshHelperCreate(SUMeshHelperRef*, SUFaceRef);
SUResult SUMeshHelperCreateWithTextureWriter(SUMeshHelperRef*, SUFaceRef, SUTextureWriterRef);
SUResult SUMeshHelperRelease(SUMeshHelperRef*);
SUResult SUMeshHelperGetNumTriangles(SUMeshHelperRef, size_t*);
SUResult SUMeshHelperGetNumVertices(SUMeshHelperRef, size_t*);
SUResult SUMeshHelperGetVertexIndices(SUMeshHelperRef, size_t, size_t[], size_t*);
SUResult SUMeshHelperGetVertices(SUMeshHelperRef, size_t, SUPoint3D[], size_t*);
SUResult SUMeshHelperGetFrontSTQCoords(SUMeshHelperRef, size_t, SUPoint3D[], size_t*);
SUResult SUMeshHelperGetBackSTQCoords(SUMeshHelperRef, size_t, SUPoint3D[], size_t*);
SUResult SUMeshHelperGetNormals(SUMeshHelperRef, size_t, SUVector3D[], size_t*);
SUResult SUTextureWriterCreate(SUTextureWriterRef*);
SUResult SUTextureWriterLoadFace(SUTextureWriterRef, SUFaceRef, long*, long*);
SUResult SUTextureWriterWriteTexture(SUTextureWriterRef, long, const char*, bool);
SUResult SUTextureWriterGetTextureFilePath(SUTextureWriterRef, long, SUStringRef*);
SUResult SUStringCreate(SUStringRef*);
SUResult SUStringRelease(SUStringRef*);
SUResult SUStringGetUTF8Length(SUStringRef, size_t*);
SUResult SUStringGetUTF8(SUStringRef, size_t, char[], size_t*);

// ---- utilidades
static char* sustr_take(SUStringRef s) {
  size_t n = 0; SUStringGetUTF8Length(s, &n);
  char* out = malloc(n + 1); size_t c = 0; SUStringGetUTF8(s, n + 1, out, &c); out[n] = 0;
  SUStringRelease(&s); return out;
}
static void json_str(FILE* f, const char* s) {
  fputc('"', f);
  for (; *s; s++) {
    unsigned char c = *s;
    if (c == '"' || c == '\\') { fputc('\\', f); fputc(c, f); }
    else if (c < 0x20) fprintf(f, "\\u%04x", c);
    else fputc(c, f);
  }
  fputc('"', f);
}
#define IN2M 0.0254

// ---- materiais
typedef struct { void* ptr; char* name; SUColor col; double opacity; bool use_op; bool textured; long tex_id; double ss, ts; size_t tw, th; } Mat;
static Mat* mats = NULL; static int nmats = 0, capmats = 0;
static SUTextureWriterRef tw;

static int mat_index(SUMaterialRef m) {
  if (!m.ptr) return -1;
  for (int i = 0; i < nmats; i++) if (mats[i].ptr == m.ptr) return i;
  if (nmats == capmats) { capmats = capmats ? capmats * 2 : 64; mats = realloc(mats, sizeof(Mat) * capmats); }
  Mat* M = &mats[nmats]; memset(M, 0, sizeof(Mat)); M->ptr = m.ptr; M->tex_id = 0;
  SUStringRef s = {0}; SUStringCreate(&s); SUMaterialGetName(m, &s); M->name = sustr_take(s);
  SUMaterialGetColor(m, &M->col); M->opacity = 1; SUMaterialGetOpacity(m, &M->opacity); SUMaterialGetUseOpacity(m, &M->use_op);
  SUTextureRef t = {0};
  if (SUMaterialGetTexture(m, &t) == 0 && t.ptr) { M->textured = true; SUTextureGetDimensions(t, &M->tw, &M->th, &M->ss, &M->ts); }
  return nmats++;
}

// ---- buffers de primitiva (por definição x material)
typedef struct { int mat; long tex; float* v; size_t nv, cv; uint32_t* idx; size_t ni, ci; long long off; } Prim;
typedef struct { int def; int mat; double xf[16]; char* name; } Child;
typedef struct {
  void* ptr; char* name; bool done;
  Prim* prims; int nprims, cprims;
  Child* ch; int nch, cch;
  long long tris;
  long long voff, ioff;  // offsets no bin (escritos)
} Def;
static Def* defs = NULL; static int ndefs = 0, cdefs = 0;
static FILE* fbin; static long long bin_pos = 0;
static long long total_tris = 0;

static int def_index(void* ptr, const char* name) {
  for (int i = 0; i < ndefs; i++) if (defs[i].ptr == ptr) return i;
  if (ndefs == cdefs) { cdefs = cdefs ? cdefs * 2 : 256; defs = realloc(defs, sizeof(Def) * cdefs); }
  Def* D = &defs[ndefs]; memset(D, 0, sizeof(Def)); D->ptr = ptr; D->name = strdup(name ? name : "");
  return ndefs++;
}
static Prim* get_prim(Def* D, int mat, long tex) {
  for (int i = 0; i < D->nprims; i++) if (D->prims[i].mat == mat && D->prims[i].tex == tex) return &D->prims[i];
  if (D->nprims == D->cprims) { D->cprims = D->cprims ? D->cprims * 2 : 8; D->prims = realloc(D->prims, sizeof(Prim) * D->cprims); }
  Prim* P = &D->prims[D->nprims++]; memset(P, 0, sizeof(Prim)); P->mat = mat; P->tex = tex; return P;
}
static void prim_push_v(Prim* P, float* vals) {   // 8 floats: pos3 nrm3 uv2
  if (P->nv + 1 > P->cv) { P->cv = P->cv ? P->cv * 2 : 1024; P->v = realloc(P->v, sizeof(float) * 8 * P->cv); }
  memcpy(P->v + P->nv * 8, vals, sizeof(float) * 8); P->nv++;
}
static void prim_push_i(Prim* P, uint32_t i) {
  if (P->ni + 1 > P->ci) { P->ci = P->ci ? P->ci * 2 : 2048; P->idx = realloc(P->idx, sizeof(uint32_t) * P->ci); }
  P->idx[P->ni++] = i;
}

static bool visible(SUDrawingElementRef de) {
  if (getenv("SKP_ALL")) return true;
  bool hid = false; SUDrawingElementGetHidden(de, &hid);
  if (hid) return false;
  SULayerRef L = {0};
  if (SUDrawingElementGetLayer(de, &L) == 0 && L.ptr) { bool vis = true; SULayerGetVisibility(L, &vis); if (!vis) return false; }
  return true;
}

static void add_face(Def* D, SUFaceRef face) {
  SUMaterialRef fm = {0}, bm = {0};
  SUFaceGetFrontMaterial(face, &fm); SUFaceGetBackMaterial(face, &bm);
  bool flip = false; SUMaterialRef m = fm;
  if (!fm.ptr && bm.ptr) { m = bm; flip = true; }
  int mi = mat_index(m);
  long tex = 0;
  SUMeshHelperRef mh = {0};
  bool textured = mi >= 0 && mats[mi].textured;
  if (textured) {
    long fid = 0, bid = 0;
    SUTextureWriterLoadFace(tw, face, &fid, &bid);
    tex = flip ? bid : fid;
    if (mats[mi].tex_id == 0) mats[mi].tex_id = tex;
    SUMeshHelperCreateWithTextureWriter(&mh, face, tw);
  } else {
    SUMeshHelperCreate(&mh, face);
  }
  size_t nt = 0, nv = 0, c = 0;
  SUMeshHelperGetNumTriangles(mh, &nt); SUMeshHelperGetNumVertices(mh, &nv);
  if (nt == 0 || nv == 0) { SUMeshHelperRelease(&mh); return; }
  size_t* ind = malloc(sizeof(size_t) * nt * 3);
  SUPoint3D* pts = malloc(sizeof(SUPoint3D) * nv);
  SUPoint3D* stq = malloc(sizeof(SUPoint3D) * nv);
  SUVector3D* nrm = malloc(sizeof(SUVector3D) * nv);
  SUMeshHelperGetVertexIndices(mh, nt * 3, ind, &c);
  SUMeshHelperGetVertices(mh, nv, pts, &c);
  SUMeshHelperGetNormals(mh, nv, nrm, &c);
  bool has_uv = false;
  if (textured) {
    if (flip) has_uv = SUMeshHelperGetBackSTQCoords(mh, nv, stq, &c) == 0;
    else has_uv = SUMeshHelperGetFrontSTQCoords(mh, nv, stq, &c) == 0;
  }
  Prim* P = get_prim(D, mi, tex);
  uint32_t base = (uint32_t)P->nv;
  for (size_t i = 0; i < nv; i++) {
    float u = 0, v = 0;
    if (has_uv && stq[i].z != 0) { u = (float)(stq[i].x / stq[i].z); v = (float)(stq[i].y / stq[i].z); }
    else if (!textured) { u = 0; v = 0; }
    double nx = nrm[i].x, ny = nrm[i].y, nz = nrm[i].z;
    if (flip) { nx = -nx; ny = -ny; nz = -nz; }
    // Z-up (pol.) -> Y-up (m)
    float vals[8] = { (float)(pts[i].x * IN2M), (float)(pts[i].z * IN2M), (float)(-pts[i].y * IN2M),
                      (float)nx, (float)nz, (float)(-ny), u, v };
    prim_push_v(P, vals);
  }
  for (size_t t = 0; t < nt; t++) {
    uint32_t a = base + (uint32_t)ind[t * 3], b = base + (uint32_t)ind[t * 3 + 1], cc = base + (uint32_t)ind[t * 3 + 2];
    if (flip) { prim_push_i(P, a); prim_push_i(P, cc); prim_push_i(P, b); }
    else { prim_push_i(P, a); prim_push_i(P, b); prim_push_i(P, cc); }
  }
  D->tris += nt;
  free(ind); free(pts); free(stq); free(nrm);
  SUMeshHelperRelease(&mh);
}

static void xf_convert(const SUTransformation* t, double out[16]) {
  // SketchUp: coluna-maior, Z-up, translação em polegadas -> Y-up metros. C * M * C^-1, C = (x, z, -y)
  const double* m = t->values;
  double M[4][4]; // M[col][row]
  for (int c = 0; c < 4; c++) for (int r = 0; r < 4; r++) M[c][r] = m[c * 4 + r];
  // permutação: novo eixo 0 = x, 1 = z, 2 = -y
  int src[3] = {0, 2, 1}; double sg[3] = {1, 1, -1};
  double R[4][4] = {{0}};
  for (int c = 0; c < 3; c++) for (int r = 0; r < 3; r++) R[c][r] = sg[c] * sg[r] * M[src[c]][src[r]];
  for (int r = 0; r < 3; r++) R[3][r] = sg[r] * M[3][src[r]] * IN2M;
  for (int c = 0; c < 3; c++) R[c][3] = 0;
  R[3][3] = 1;
  // escala w (homogênea) raramente != 1
  if (M[3][3] != 0 && M[3][3] != 1) for (int r = 0; r < 3; r++) R[3][r] /= M[3][3];
  for (int c = 0; c < 4; c++) for (int r = 0; r < 4; r++) out[c * 4 + r] = R[c][r];
}

static void process_def(int di, SUEntitiesRef ents);

static void add_child(int pdi, int cdi, int mat, const SUTransformation* t, const char* nm) {
  Def* D = &defs[pdi];
  if (D->nch == D->cch) { D->cch = D->cch ? D->cch * 2 : 16; D->ch = realloc(D->ch, sizeof(Child) * D->cch); }
  Child* C = &D->ch[D->nch++]; C->def = cdi; C->mat = mat; xf_convert(t, C->xf); C->name = strdup(nm ? nm : "");
}

static void flush_def(Def* D) {
  // grava primitivas no binário: [verts float*8][indices u32]
  for (int i = 0; i < D->nprims; i++) {
    Prim* P = &D->prims[i];
    P->off = bin_pos; bin_pos += (long long)P->nv * 32 + (long long)P->ni * 4;
    fwrite(P->v, sizeof(float) * 8, P->nv, fbin);
    fwrite(P->idx, sizeof(uint32_t), P->ni, fbin);
    free(P->v); free(P->idx); P->v = NULL; P->idx = NULL;
  }
}

static void process_def(int di, SUEntitiesRef ents) {
  if (defs[di].done) return;
  defs[di].done = true;
  size_t n = 0, c = 0;
  SUEntitiesGetNumFaces(ents, &n);
  if (n) {
    SUFaceRef* faces = malloc(sizeof(SUFaceRef) * n); SUEntitiesGetFaces(ents, n, faces, &c);
    for (size_t i = 0; i < c; i++) if (visible(SUFaceToDrawingElement(faces[i]))) add_face(&defs[di], faces[i]);
    free(faces);
  }
  n = 0; SUEntitiesGetNumGroups(ents, &n);
  if (n) {
    SUGroupRef* g = malloc(sizeof(SUGroupRef) * n); SUEntitiesGetGroups(ents, n, g, &c);
    for (size_t i = 0; i < c; i++) {
      SUDrawingElementRef de = SUGroupToDrawingElement(g[i]);
      if (!visible(de)) continue;
      SUComponentDefinitionRef cd = {0}; SUGroupGetDefinition(g[i], &cd);
      SUStringRef s = {0}; SUStringCreate(&s); SUComponentDefinitionGetName(cd, &s); char* nm = sustr_take(s);
      int ci = def_index(cd.ptr, nm);
      SUEntitiesRef ce = {0}; SUComponentDefinitionGetEntities(cd, &ce);
      process_def(ci, ce);
      SUMaterialRef m = {0}; SUDrawingElementGetMaterial(de, &m);
      SUTransformation t; SUGroupGetTransform(g[i], &t);
      add_child(di, ci, mat_index(m), &t, nm);
      free(nm);
    }
    free(g);
  }
  n = 0; SUEntitiesGetNumInstances(ents, &n);
  if (n) {
    SUComponentInstanceRef* ins = malloc(sizeof(SUComponentInstanceRef) * n); SUEntitiesGetInstances(ents, n, ins, &c);
    for (size_t i = 0; i < c; i++) {
      SUDrawingElementRef de = SUComponentInstanceToDrawingElement(ins[i]);
      if (!visible(de)) continue;
      SUComponentDefinitionRef cd = {0}; SUComponentInstanceGetDefinition(ins[i], &cd);
      SUStringRef s = {0}; SUStringCreate(&s); SUComponentDefinitionGetName(cd, &s); char* nm = sustr_take(s);
      int ci = def_index(cd.ptr, nm);
      SUEntitiesRef ce = {0}; SUComponentDefinitionGetEntities(cd, &ce);
      process_def(ci, ce);
      SUMaterialRef m = {0}; SUDrawingElementGetMaterial(de, &m);
      SUTransformation t; SUComponentInstanceGetTransform(ins[i], &t);
      add_child(di, ci, mat_index(m), &t, nm);
      free(nm);
    }
    free(ins);
  }
  // grava geometria desta definição
  Def* D = &defs[di];
  flush_def(D);
  total_tris += D->tris;
}

int main(int argc, char** argv) {
  if (argc < 3) { fprintf(stderr, "uso: skpexport arquivo.skp pasta_saida\n"); return 1; }
  char path[4096];
  SUInitialize();
  SUModelRef model = {0};
  SUResult r = SUModelCreateFromFile(&model, argv[1]);
  if (r != 0) { fprintf(stderr, "falha ao abrir (%d)\n", r); return 2; }
  fprintf(stderr, "modelo aberto\n");
  SUTextureWriterCreate(&tw);
  snprintf(path, sizeof path, "%s/geom.bin", argv[2]);
  fbin = fopen(path, "wb");
  SUEntitiesRef root = {0}; SUModelGetEntities(model, &root);
  int ri = def_index((void*)1, "__root__");
  process_def(ri, root);
  fclose(fbin);
  fprintf(stderr, "definições %d, materiais %d, triângulos únicos %lld\n", ndefs, nmats, total_tris);
  // texturas
  snprintf(path, sizeof path, "%s/tex", argv[2]);
  char cmd[4200]; snprintf(cmd, sizeof cmd, "mkdir -p '%s'", path); system(cmd);
  for (int i = 0; i < nmats; i++) {
    if (!mats[i].textured || mats[i].tex_id == 0) continue;
    char fp[4096]; snprintf(fp, sizeof fp, "%s/tex/m%d.png", argv[2], i);
    if (SUTextureWriterWriteTexture(tw, mats[i].tex_id, fp, false) != 0) {
      snprintf(fp, sizeof fp, "%s/tex/m%d.jpg", argv[2], i);
      SUTextureWriterWriteTexture(tw, mats[i].tex_id, fp, false);
    }
  }
  // manifesto
  snprintf(path, sizeof path, "%s/manifest.json", argv[2]);
  FILE* f = fopen(path, "w");
  fprintf(f, "{\"materials\":[\n");
  for (int i = 0; i < nmats; i++) {
    Mat* M = &mats[i];
    fprintf(f, "%s{\"name\":", i ? ",\n" : ""); json_str(f, M->name);
    fprintf(f, ",\"color\":[%d,%d,%d,%d],\"opacity\":%.3f,\"useOpacity\":%s,\"textured\":%s,\"texId\":%ld,\"texSize\":[%zu,%zu]}",
            M->col.red, M->col.green, M->col.blue, M->col.alpha, M->opacity, M->use_op ? "true" : "false",
            M->textured ? "true" : "false", M->tex_id, M->tw, M->th);
  }
  fprintf(f, "],\n\"defs\":[\n");
  for (int i = 0; i < ndefs; i++) {
    Def* D = &defs[i];
    fprintf(f, "%s{\"name\":", i ? ",\n" : ""); json_str(f, D->name);
    fprintf(f, ",\"tris\":%lld,\"prims\":[", D->tris);
    for (int p = 0; p < D->nprims; p++) {
      Prim* P = &D->prims[p];
      fprintf(f, "%s{\"mat\":%d,\"tex\":%ld,\"vOff\":%lld,\"nv\":%zu,\"iOff\":%lld,\"ni\":%zu}", p ? "," : "", P->mat, P->tex,
              P->off, P->nv, P->off + (long long)P->nv * 32, P->ni);
    }
    fprintf(f, "],\"children\":[");
    for (int c = 0; c < D->nch; c++) {
      Child* C = &D->ch[c];
      fprintf(f, "%s{\"def\":%d,\"mat\":%d,\"xf\":[", c ? "," : "", C->def, C->mat);
      for (int k = 0; k < 16; k++) fprintf(f, "%s%.6g", k ? "," : "", C->xf[k]);
      fprintf(f, "]}");
    }
    fprintf(f, "]}");
  }
  fprintf(f, "],\"root\":%d}\n", ri);
  fclose(f);
  SUModelRelease(&model);
  SUTerminate();
  fprintf(stderr, "ok\n");
  return 0;
}

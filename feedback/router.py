"""Optional title encoder and scorer. Supply your own labeled titles and local model."""
import collections, os, re
import numpy as np

TAGS = ['rate-limits','mcp','model-behavior','performance','skills']
ENCODER = 'BAAI/bge-small-en-v1.5'
REV = '5c38ec7c405ec4b44b94cc5a9bb96e735b38267a'

def embed(titles):
    import torch
    from transformers import AutoModel, AutoTokenizer
    torch.set_num_threads(min(5,os.cpu_count() or 1))
    src=os.environ.get('MODEL_DIR',ENCODER)
    opts=dict(local_files_only=True,trust_remote_code=False)
    if src==ENCODER: opts['revision']=REV
    tok=AutoTokenizer.from_pretrained(src,**opts)
    model=AutoModel.from_pretrained(src,use_safetensors=True,**opts).eval()
    parts=[]
    with torch.inference_mode():
        for i in range(0,len(titles),32):
            batch=tok(titles[i:i+32],return_tensors='pt',padding=True,truncation=True,max_length=128)
            parts.append(model(**batch).last_hidden_state[:,0].cpu().numpy())
    return norm(np.vstack(parts))

def norm(x):
    return x/np.maximum(np.linalg.norm(x,axis=1,keepdims=True),1e-10)

def tokens(s):
    return collections.Counter(re.findall('[a-z0-9]+',s.lower()))

def lexical(texts,count):
    words=list(map(tokens,texts))
    df=collections.Counter(k for w in words[:count] for k in w)
    table={k:i for i,k in enumerate(df)}
    idf=np.array([1+np.log((count+1)/(1+f)) for f in df.values()])
    tf=np.zeros((len(words),len(table)))
    for i,row in enumerate(words):
        for k,c in row.items():
            if k in table: tf[i,table[k]]=1+np.log(c)
    return norm(tf*idf)

def rank(sim,y):
    scores=np.column_stack([np.sort(sim[:,y==i],axis=1)[:,-3:].mean(axis=1) for i in range(len(TAGS))])
    ordered=np.argsort(-scores,axis=1,kind='stable')
    values=np.take_along_axis(scores,ordered,axis=1)
    return ordered[:,0],values[:,0]-values[:,1],ordered,scores

def metrics(y,p):
    cm=np.zeros((5,5),int)
    for a,b in zip(y,p): cm[a,b]+=1
    f=2*cm.diagonal()/np.maximum(1,cm.sum(0)+cm.sum(1))
    return dict(n=len(y),hits=int((p==y).sum()),accuracy=float((p==y).mean()),macroF1=float(f.mean()),matrix=cm.tolist())


def route_titles(references, labels, queries):
    if len(references) != len(labels) or not queries:
        raise ValueError("Need one label per reference, plus at least one query")
    if set(labels) != set(TAGS) or min(labels.count(t) for t in TAGS) < 3:
        raise ValueError("Need at least three reference titles for each target label")
    y = np.array([TAGS.index(t) for t in labels])
    n = len(references)
    titles = list(references) + list(queries)
    sparse = lexical(titles, n)
    dense = embed(titles)
    dense = norm(dense - dense[:n].mean(0))
    results = {}
    for method, vec in [('tfidf', sparse), ('bge', dense)]:
        predictions, gaps, _, _ = rank(vec[n:] @ vec[:n].T, y)
        results[method] = [(TAGS[pred],float(gap)) for pred,gap in zip(predictions,gaps)]
    return results

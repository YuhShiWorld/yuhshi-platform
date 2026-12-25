"""
Makes apps/app/public/models/person.onnx (registers/lenses.v1.json `backs`) from MediaPipe's selfie_segmentation.tflite
(npm @mediapipe/selfie_segmentation, Apache-2.0): the same weights and steps, written for the ONNX runtime YuhShi already has.
Run: pip install tflite onnx numpy; python3 scripts/person-model.py selfie_segmentation.tflite apps/app/public/models/person.onnx 256 256
"""
import tflite,glob,sys,numpy as np,onnx
from onnx import helper as H,numpy_helper as N,TensorProto as T
src,dst,hh,ww=sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4])
m=tflite.Model.GetRootAsModel(open(src,'rb').read(),0); g=m.Subgraphs(0)
nm={v:k for k,v in vars(tflite.BuiltinOperator).items() if isinstance(v,int)}
const={}; alias={}; nodes=[]; init=[]; cnt=0
def uid(p='n'):
    global cnt; cnt+=1; return f'{p}{cnt}'
DT={0:np.float32,1:np.float16,2:np.int32}
def data(i):
    i=alias.get(i,i); t=g.Tensors(i); b=m.Buffers(t.Buffer())
    if b.DataLength()==0: return None
    a=np.frombuffer(b.DataAsNumpy().tobytes(),DT[t.Type()]).reshape(t.ShapeAsNumpy() if t.ShapeLength() else ())
    return a.astype(np.float32) if t.Type()==1 else a
def add(a,p='c'):
    k=uid(p); init.append(N.from_array(np.ascontiguousarray(a),k)); return k
name={}   # tensor -> NCHW value name
def val(i):
    i=alias.get(i,i)
    if i in name: return name[i]
    a=data(i); assert a is not None,i
    if a.ndim==4: a=a.transpose(0,3,1,2)
    name[i]=add(a); return name[i]
def op(t,ins,**k):
    o=uid('v'); nodes.append(H.make_node(t,ins,[o],**k)); return o
def act(x,f):
    if f==0: return x
    if f==1: return op('Relu',[x])
    if f==3: return op('Clip',[x,add(np.float32(0)),add(np.float32(6))])
    raise Exception(f)
def opts(o,c): x=c(); q=o.BuiltinOptions(); x.Init(q.Bytes,q.Pos); return x
shape=lambda i: g.Tensors(i).ShapeAsNumpy()
inp=g.Inputs(0); name[inp]=op('Transpose',['input'],perm=[0,3,1,2])
def pads(i,k,s,d,same):
    if not same: return [0,0,0,0]
    out=[]
    for a in (0,1):
        n=shape(i)[1+a]; e=(k[a]-1)*d[a]+1; p=max((-(-n//s[a])-1)*s[a]+e-n,0); out.append((p//2,p-p//2))
    return [out[0][0],out[1][0],out[0][1],out[1][1]]
for q in range(g.OperatorsLength()):
    o=g.Operators(q); c=m.OperatorCodes(o.OpcodeIndex()); t=nm[max(c.BuiltinCode(),c.DeprecatedBuiltinCode())]; I=[o.Inputs(j) for j in range(o.InputsLength())]; O=o.Outputs(0)
    if t=='DEQUANTIZE': alias[O]=alias.get(I[0],I[0]); continue
    if t in('CONV_2D','DEPTHWISE_CONV_2D'):
        dw=t[0]=='D'; x=opts(o,tflite.DepthwiseConv2DOptions if dw else tflite.Conv2DOptions); w=data(I[1]); 
        w=w.transpose(3,0,1,2) if dw else w.transpose(0,3,1,2)
        k=w.shape[2:]; s=[x.StrideH(),x.StrideW()]; d=[x.DilationHFactor(),x.DilationWFactor()]
        r=op('Conv',[val(I[0]),add(w),add(data(I[2]))],strides=s,dilations=d,kernel_shape=list(k),group=w.shape[0] if dw else 1,pads=pads(I[0],k,s,d,x.Padding()==0)); name[O]=act(r,x.FusedActivationFunction())
    elif t in('ADD','MUL'):
        x=opts(o,tflite.AddOptions if t=='ADD' else tflite.MulOptions); name[O]=act(op('Add' if t=='ADD' else 'Mul',[val(I[0]),val(I[1])]),x.FusedActivationFunction())
    elif t=='RELU': name[O]=op('Relu',[val(I[0])])
    elif t=='LOGISTIC': name[O]=op('Sigmoid',[val(I[0])])
    elif t=='HARD_SWISH': name[O]=op('HardSwish',[val(I[0])])
    elif t=='AVERAGE_POOL_2D':
        x=opts(o,tflite.Pool2DOptions); k=[x.FilterHeight(),x.FilterWidth()]; assert list(k)==list(shape(I[0])[1:3]),k; name[O]=op('GlobalAveragePool',[val(I[0])])
    elif t=='RESIZE_BILINEAR':
        x=opts(o,tflite.ResizeBilinearOptions); a,b=shape(I[0]),shape(O); mode='half_pixel' if x.HalfPixelCenters() else 'align_corners' if x.AlignCorners() else 'asymmetric'
        name[O]=op('Resize',[val(I[0]),'',add(np.array([1,1,b[1]/a[1],b[2]/a[2]],np.float32))],mode='linear',coordinate_transformation_mode=mode)
    elif t=='CUSTOM':
        w=data(I[1]); b=data(I[2]); print('custom',w.shape,b.shape,shape(I[0]),shape(O),o.CustomOptionsAsNumpy())
        # weights are [out, h, w, in]; ConvTranspose wants [in, out, h, w]
        w=w.transpose(3,0,1,2); name[O]=op('ConvTranspose',[val(I[0]),add(w),add(b)],strides=[2,2],kernel_shape=list(w.shape[2:]),pads=[(w.shape[2]-2)//2]*4)
    else: raise Exception(t)
out=name[g.Outputs(0)]; nodes.append(H.make_node('Transpose',[out],['mask'],perm=[0,2,3,1]))
G=H.make_graph(nodes,'yuhshi-person',[H.make_tensor_value_info('input',T.FLOAT,[1,hh,ww,3])],[H.make_tensor_value_info('mask',T.FLOAT,[1,hh,ww,1])],init)
M=H.make_model(G,opset_imports=[H.make_opsetid('',17)]); M.ir_version=8; onnx.checker.check_model(M); onnx.save(M,dst); print('saved',len(M.SerializeToString()))

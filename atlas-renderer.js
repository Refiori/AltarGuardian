// Ортографическая камера, карта теней и процедурные материалы. Никаких сетевых ресурсов.
function createAtlasRenderer(canvas) {
    const gl = canvas.getContext('webgl2', {alpha:false, antialias:true, powerPreference:'high-performance'});
    if (!gl) return null;

    const noise = `
        float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
        float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
            return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y); }
        float fbm(vec2 p){ return noise(p)*.54+noise(p*2.13+9.)*.26+noise(p*4.53-21.)*.13+noise(p*9.14)*.07; }`;
    function program(vertex, fragment) {
        const p = gl.createProgram();
        for (const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
            const shader=gl.createShader(type);
            gl.shaderSource(shader,'#version 300 es\nprecision highp float;\n'+source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
            gl.attachShader(p,shader); gl.deleteShader(shader);
        }
        gl.linkProgram(p);
        if (!gl.getProgramParameter(p,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
        return p;
    }
    const lightProjection = `
        const vec3 sunDir=vec3(-.556,.783,.277);
        vec4 shadowPosition(vec3 p) {
            vec3 right=normalize(cross(vec3(0,1,0),sunDir));
            return vec4(dot(right,p)/36.,dot(cross(sunDir,right),p)/33.,-dot(sunDir,p)/58.,1.);
        }`;
    const sky=program(`out vec2 uv; void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,1.,1.);}`,
        `in vec2 uv; out vec4 result; uniform vec4 cycle; uniform vec2 viewport;
        ${noise}
        void main(){
            float t=cycle.x, night=cycle.y, dusk=cycle.z, weather=cycle.w;
            vec2 p=vec2(uv.x*viewport.x/viewport.y,uv.y);
            vec3 horizon=mix(vec3(.94,.80,.65),vec3(.29,.28,.43),night);
            vec3 zenith=mix(vec3(.30,.54,.67),vec3(.038,.069,.15),night);
            horizon=mix(horizon,vec3(.97,.63,.47),dusk*.7);
            vec3 c=mix(horizon,zenith,smoothstep(.35,1.09,uv.y));
            vec2 disk=(uv-vec2(.24+.45*night,.845+.025*night))*vec2(viewport.x/viewport.y,1.);
            float dist=length(disk);
            c+=vec3(.40,.28,.16)*exp(-dist*8.)*(1.-.65*night);
            c=mix(c,mix(vec3(1.,.94,.75),vec3(.84,.89,1.),night),1.-smoothstep(.032,.034,dist));
            vec2 stars=p*360.;float star=hash(floor(stars));
            c+=night*step(.992,star)*(1.-smoothstep(.02,.35,length(fract(stars)-.5)))*.7;
            // Облака разной глубины плывут с ветром. Соседняя проба плотности даёт светлую кромку.
            vec2 wind=vec2(t*.026,0.);
            vec2 field=p*vec2(3.3,7.8)-wind;
            float density=fbm(field)+.18*noise(field*2.1+5.)+.042*noise(field*14.);
            float cover=smoothstep(.49-weather*.10,.75-weather*.08,density);
            float edge=clamp((density-fbm(field+vec2(-.12,.13))-.09)*3.,0.,1.);
            vec3 cloud=mix(vec3(.74,.78,.79),vec3(1.,.95,.84),.2+edge*.8);
            cloud=mix(cloud,vec3(.28,.34,.47),night*.83+weather*.15);
            c=mix(c,cloud,cover*smoothstep(.34,.71,uv.y)*.70);
            // Поперечное сечение объёма из объединённых эллипсоидов: толщина и нормаль
            // определяют прозрачность и подсветку кромки каждой отдельной гряды облаков.
            for(int i=0;i<5;i++){
                float k=float(i),ratio=viewport.x/viewport.y;
                float cx=mod(.24+k*.453+t*(.006+k*.0004),ratio+.64)-.32;
                vec2 q=(p-vec2(cx,.76+.095*sin(k*4.15)))/(.75+.22*sin(k*2.4));
                float thickness=0.; vec3 cloudNormal=vec3(0.,0.,1.);
                for(int j=0;j<4;j++){
                    float l=float(j);
                    vec2 local=(q-vec2((l-1.5)*.065,.018*sin(l*2.1+k)))/vec2(.088,.028+.014*sin(l+k));
                    float d=1.-dot(local,local);
                    if(d>thickness){thickness=d;cloudNormal=normalize(vec3(local,sqrt(d)));}
                }
                float edgeNoise=noise(p*45.-wind)*.13;
                float alpha=smoothstep(.01,.65,thickness-edgeNoise)*(.70-.20*weather);
                float light=.5+.5*dot(cloudNormal,normalize(vec3(-.48,.7,.45)));
                vec3 tone=mix(vec3(.69,.75,.80),vec3(1.,.97,.86),light);
                c=mix(c,mix(tone,vec3(.32,.38,.51),night*.88),alpha);
            }
            result=vec4(mix(c,c*vec3(.77,.83,.90),weather*.76),1.);
        }`);
    const shadow=program(`layout(location=0) in vec3 pos; ${lightProjection}
        void main(){gl_Position=shadowPosition(pos);}`, 'void main(){}');
    const world=program(`layout(location=0) in vec3 pos; layout(location=1) in vec3 normal;
        layout(location=2) in vec3 color; layout(location=3) in vec3 surface;
        out vec3 P,N,C,S; out vec3 lightUV;
        uniform vec4 lens; ${lightProjection}
        void main(){P=pos;N=normal;C=color;S=surface;lightUV=shadowPosition(pos).xyz*.5+.5;
            float x=dot(pos,vec3(.82,0.,-.57));float y=dot(pos,vec3(.24,-.91,.35));
            float depth=dot(pos,vec3(.519,.424,.746));
            if(depth>140.)depth=140.+(depth-140.)/(1.+(depth-140.)/48.);
            gl_Position=vec4(x*lens.x+lens.w,lens.z-y*lens.y,-depth/200.,1.);}`,
        `in vec3 P,N,C,S,lightUV; out vec4 result; uniform highp sampler2DShadow shadowMap;
        uniform vec4 cycle; uniform float shadowTexel, valleyFloor; ${lightProjection} ${noise}
        float visibility(float diffuse){
            if(any(greaterThan(abs(lightUV.xy-.5),vec2(.495)))) return 1.;
            float total=0., bias=.00028+.00085*(1.-diffuse);
            for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)
                total+=texture(shadowMap,vec3(lightUV.xy+vec2(i,j)*shadowTexel*1.4,lightUV.z-bias));
            return total/9.;
        }
        void main(){
            float t=cycle.x, night=cycle.y, dusk=cycle.z, wet=cycle.w;
            vec3 n=normalize(N),col=C;
            float material=floor(S.x+.5),detail=1.-smoothstep(.04,.22,length(fwidth(P)));
            if(material>=7.){
                // Свет на склонах интерполируется между вершинами. Воздушная перспектива
                // объединяет гряды с небом, в непогоду ложбины постепенно заполняются дымкой.
                float distanceFade=smoothstep(8.,29.,-dot(P.xz,vec2(.57,.82)));
                float elevation=P.y-valleyFloor, along=dot(P.xz,vec2(.82,-.57));
                vec2 flank=vec2(along+.54*elevation,elevation);
                float folds=fbm(flank*vec2(1.15,.53));
                float couloir=fbm(vec2(along*2.7-elevation*.92+folds*3.,elevation*.71));
                col*=.90+.19*folds+.11*(couloir-.5);
                if(material>=9.){
                    float snowLine=(material==9.?3.95:2.75)-1.35*n.y;
                    float snow=smoothstep(-.18,.38,elevation-snowLine+(couloir-.55)*3.3+(folds-.5)*2.);
                    float sun=clamp(.45+.55*dot(n,normalize(vec3(-.86,.47,.30))),0.,1.);
                    col=mix(col,mix(vec3(.63,.72,.80),vec3(.96,.91,.83),sun),snow);
                }else{
                    float grove=smoothstep(.42,.68,folds+.14*noise(flank*8.));
                    col*=1.-.12*grove;
                }
                col*=mix(vec3(1.),vec3(.27,.34,.50),night);
                col+=vec3(.12,.052,.020)*dusk;
                vec3 air=mix(mix(vec3(.77,.80,.79),vec3(.87,.72,.64),dusk),vec3(.15,.21,.32),night);
                float hollow=(1.-smoothstep(.8,3.1,elevation))*(.7+.3*folds);
                float fog=distanceFade*(.16+.36*wet)+wet*.06+hollow*(.13+.12*wet);
                result=vec4(mix(col,air,fog),1.);
                return;
            }
            vec2 uv=abs(n.y)>.65?P.xz:vec2(abs(n.x)>abs(n.z)?P.z:P.x,P.y);
            float broad=noise(P.xz*.44+P.y*.6);
            if(material==1.){ // луговая трава и пятна вереска
                col*=.90+.16*broad+.065*noise(P.xz*2.);
                col=mix(col,vec3(.75,.69,.40),.13*smoothstep(.54,.8,fbm(P.xz*.8)));
            } else if(material==2.){ // осадочные слои на сколе острова
                float layers=sin(P.y*8.+2.*noise(P.xz*.6)+.35*P.x);
                col*=.83+.23*broad+.07*layers;
                col=mix(col,vec3(.39,.52,.40),.22*smoothstep(.42,.73,broad)*smoothstep(-4.,-.3,P.y));
            } else if(material==3.){ // кладка на вертикальных гранях
                if(abs(n.y)<.6){vec2 b=uv*vec2(1.9,3.6); b.x+=.5*mod(floor(b.y),2.);
                vec2 edge=min(fract(b),1.-fract(b));
                float joint=1.-smoothstep(.016,.09,min(edge.x,edge.y));
                col*=1.+detail*(.10*(hash(floor(b))-.5)-.20*joint);}}
            else if(material==4.){float row=P.y*7.;
                vec2 ridge=normalize(vec2(-n.z,n.x)+.0001);
                float tiles=dot(P.xz,ridge)*3.4+.5*mod(floor(row),2.);
                vec2 f=fract(vec2(tiles,row));
                float seam=1.-smoothstep(.02,.12,min(f.y,min(f.x,1.-f.x)));
                col*=1.+detail*(.12*(hash(floor(vec2(tiles,row)))-.45)-.18*seam);}
            else if(material==5.){ // вода: две системы ряби и узкие блики на гребнях
                float ripple=sin(P.x*6.+1.4*sin(P.z*2.8+t)+t*2.3)*sin(P.z*7.1-t*2.);
                col+=vec3(.15,.23,.22)*pow(max(ripple,0.),6.)*(.45+wet);}
            else if(material==6.){col*=.9+.19*noise(uv*7.);}
            float ndl=max(0.,dot(n,sunDir)), shadowLight=visibility(ndl);
            vec3 ambient=mix(vec3(.59,.66,.77),vec3(.29,.34,.51),night);
            vec3 sunlight=mix(vec3(1.,.94,.80),vec3(.40,.50,.71),night);
            vec3 shaded=col*(ambient+sunlight*(.30+.39*ndl)*mix(.19,1.,shadowLight)*(1.-wet*.33));
            shaded+=col*vec3(.15,.065,0.)*dusk;
            float altar=exp(-.19*distance(P,vec3(0,3.,0)));
            shaded+=vec3(.04,.20,.21)*altar*(.25+night)*(.9+.1*sin(t*2.));
            if(S.y>.5)shaded=mix(col*1.04,col*vec3(1.22,1.13,.95),night);
            float mist=smoothstep(10.,42.,-dot(P.xz,vec2(.57,.82)))*(.24+wet*.1);
            result=vec4(mix(shaded,mix(vec3(.73,.76,.73),vec3(.20,.25,.37),night),mist),S.z);
        }`);
    const bufferSize=Math.min(2048,gl.getParameter(gl.MAX_TEXTURE_SIZE));
    const depthTexture=gl.createTexture(), fb=gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D,depthTexture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.DEPTH_COMPONENT24,bufferSize,bufferSize,0,gl.DEPTH_COMPONENT,gl.UNSIGNED_INT,null);
    for(const axis of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,axis,gl.CLAMP_TO_EDGE);
    for(const filter of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,filter,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb); gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,depthTexture,0);
    gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('Карта теней недоступна');
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    const locations=(p,names)=>Object.fromEntries(names.map(n=>[n,gl.getUniformLocation(p,n)]));
    const skyU=locations(sky,['cycle','viewport']), worldU=locations(world,['lens','cycle','shadowTexel','valleyFloor']);
    const statics=new Map();
    function batch(){const vao=gl.createVertexArray(), buffer=gl.createBuffer();
        gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
        for(let i=0;i<4;i++){gl.enableVertexAttribArray(i);gl.vertexAttribPointer(i,3,gl.FLOAT,false,48,12*i);}
        return {vao,buffer,count:0};}
    const moving=batch(), transparent=batch();
    let scratch=new Float32Array(1<<20);
    function upload(target,faces,usage){
        let at=0;
        for(const f of faces){
            const v=f.vertices, n=f.normal;
            if(at+(v.length-2)*36>scratch.length){const next=new Float32Array(scratch.length*2);next.set(scratch);scratch=next;}
            for(let j=1;j<v.length-1;j++)for(const i of [0,j,j+1]){
                const p=v[i], norm=f.normals?.[i]||n;
                scratch[at++]=p[0];scratch[at++]=p[1];scratch[at++]=p[2];
                scratch[at++]=norm[0];scratch[at++]=norm[1];scratch[at++]=norm[2];
                if(f.colors){
                    const c=f.colors[i];scratch[at++]=((c>>16)&255)/255;scratch[at++]=((c>>8)&255)/255;scratch[at++]=(c&255)/255;
                }else{scratch[at++]=f.r;scratch[at++]=f.g;scratch[at++]=f.b;}
                scratch[at++]=f.kind;scratch[at++]=f.glow;scratch[at++]=f.alpha;
            }
        }
        gl.bindBuffer(gl.ARRAY_BUFFER,target.buffer);
        gl.bufferData(gl.ARRAY_BUFFER,scratch.subarray(0,at),usage);target.count=at/12;
    }
    function draw(batch){if(batch.count){gl.bindVertexArray(batch.vao);gl.drawArrays(gl.TRIANGLES,0,batch.count);}}
    function invalidate(key){const b=statics.get(key);if(b){gl.deleteVertexArray(b.vao);gl.deleteBuffer(b.buffer);statics.delete(key);}}
    return {
        has:key=>statics.has(key), invalidate,
        cache(key,faces){const b=batch();upload(b,faces,gl.STATIC_DRAW);statics.set(key,b);},
        render(faces,view){
            const {w,h,scale,width,height,origin,time,night,warmth,wet}=view;
            if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
            upload(moving,faces.filter(f=>f.alpha>=.995),gl.STREAM_DRAW);
            upload(transparent,faces.filter(f=>f.alpha<.995).sort((a,b)=>a.depth-b.depth),gl.STREAM_DRAW);
            gl.bindTexture(gl.TEXTURE_2D,null);gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.viewport(0,0,bufferSize,bufferSize);
            gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.clear(gl.DEPTH_BUFFER_BIT);gl.useProgram(shadow);
            for(const [key,b] of statics)if(key!=='highlands')draw(b);draw(moving);
            gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,w,h);gl.clear(gl.DEPTH_BUFFER_BIT);
            gl.disable(gl.DEPTH_TEST);gl.useProgram(sky);gl.uniform4f(skyU.cycle,time,night,warmth,wet);gl.uniform2f(skyU.viewport,w,h);
            gl.bindVertexArray(null);gl.drawArrays(gl.TRIANGLES,0,3);
            gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.useProgram(world);gl.bindTexture(gl.TEXTURE_2D,depthTexture);
            gl.uniform4f(worldU.lens,2*scale/width,2*scale/height,1-2*origin/height,2*view.panX/width);
            gl.uniform4f(worldU.cycle,time,night,warmth,wet);gl.uniform1f(worldU.shadowTexel,1/bufferSize);
            gl.uniform1f(worldU.valleyFloor,view.valleyFloor);
            for(const b of statics.values())draw(b);draw(moving);
            gl.depthMask(false);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);draw(transparent);
            gl.disable(gl.BLEND);gl.depthMask(true);gl.bindVertexArray(null);
        }
    };
}

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;

[assembly: AssemblyTitle("Dooramp '95 Launcher")]
[assembly: AssemblyProduct("Dooramp '95 Launcher")]
[assembly: AssemblyVersion("1.0.0.4")]

sealed class Starter : Form {
    const string Title = "Dooramp '95 Launcher";
    const string Raw = "https://raw.githubusercontent.com/bennybucketsdoo/dooramp-95/";
    readonly Label stage = new Label(), info = new Label(), subtitle = new Label();
    readonly Panel track = new Panel(), fill = new Panel();
    readonly Button action = new Button();
    readonly Color gold = Color.FromArgb(255,207,44);
    readonly Color pale = Color.FromArgb(173,206,238);
    readonly Dictionary<string,byte[]> assets = new Dictionary<string,byte[]>();
    CancellationTokenSource stop;
    string[] config;
    string root, games;
    volatile HttpWebRequest active;
    bool busy;
    long total, complete;

    [STAThread]
    static void Main() {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        using(var guard = new Mutex(false,@"Local\Dooramp95StarterAlpha4")) {
            try { if(!guard.WaitOne(0))return; } catch(AbandonedMutexException){}
            try { Application.Run(new Starter()); } finally { guard.ReleaseMutex(); }
        }
    }

    static Stream Resource(string name) {return Assembly.GetExecutingAssembly().GetManifestResourceStream(name);}
    void TextBoxAt(Label label,int x,int y,int w,int h,float size,Color color,FontStyle style) {
        label.SetBounds(x,y,w,h);
        label.ForeColor=color;
        label.Font=new Font("Segoe UI",size,style);
        label.TextAlign=ContentAlignment.MiddleLeft;
        Controls.Add(label);
    }
    Starter() {
        Text=Title;
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        FormBorderStyle=FormBorderStyle.FixedSingle;
        MaximizeBox=false;
        StartPosition=FormStartPosition.CenterScreen;
        BackColor=Color.FromArgb(4,16,40);
        ClientSize=new Size(550,262);
        AutoScaleDimensions=new SizeF(96,96);
        AutoScaleMode=AutoScaleMode.Dpi;
        var logo=new PictureBox{Image=Image.FromStream(Resource("logo")),SizeMode=PictureBoxSizeMode.Zoom};
        logo.SetBounds(25,16,164,78);
        Controls.Add(logo);
        TextBoxAt(subtitle,205,31,320,42,11,gold,FontStyle.Bold|FontStyle.Italic);
        subtitle.Text="WINDOWS   /   GAME LAUNCHER";
        TextBoxAt(stage,26,102,500,34,14,Color.White,FontStyle.Bold);
        stage.Text="Checking installed files";
        track.SetBounds(30,151,490,9);
        track.BackColor=Color.FromArgb(37,64,98);
        fill.BackColor=gold;
        fill.SetBounds(0,0,0,9);
        track.Controls.Add(fill);
        Controls.Add(track);
        TextBoxAt(info,27,175,367,64,10,pale,FontStyle.Regular);
        info.Text="The first launch downloads Electron and game files from GitHub. Later launches work offline.";
        action.SetBounds(406,189,114,37);
        action.Font=new Font("Segoe UI",10,FontStyle.Bold);
        action.BackColor=Color.FromArgb(25,60,107);
        action.ForeColor=Color.White;
        action.FlatStyle=FlatStyle.Flat;
        action.FlatAppearance.BorderColor=Color.FromArgb(86,133,181);
        action.Text="Cancel";
        Controls.Add(action);
        action.Click+=(s,e)=>{if(busy)Close();else Run();};
        FormClosing+=(s,e)=>{if(busy){e.Cancel=true;stop.Cancel();action.Enabled=false;stage.Text="Stopping download";var r=active;if(r!=null)r.Abort();}};
        Shown+=(s,e)=>Run();
    }
    async void Run(){
        busy=true;
        stop=new CancellationTokenSource();
        action.Text="Cancel";
        try{
            string exe=await Task.Run(()=>Prepare());
            stop.Token.ThrowIfCancellationRequested();
            stage.Text="Starting Dooramp ’95";
            Process.Start(new ProcessStartInfo(exe){WorkingDirectory=root,UseShellExecute=true});
            busy=false;
            Close();
        }catch(Exception error){
            busy=false;
            if(stop.IsCancellationRequested){Close();return;}
            stage.Text="Setup paused";
            info.Text=error is InvalidDataException?error.Message:
                error is WebException?"GitHub is unavailable. Check your connection and retry. Completed files are saved.":
                "Could not prepare Dooramp. Check free space and folder access. "+error.Message;
            action.Text="Retry";
            action.Enabled=true;
        }
    }
    void Report(string label,string detail,double ratio){
        stop.Token.ThrowIfCancellationRequested();
        BeginInvoke((Action)(()=>{
            stage.Text=label;
            info.Text=detail;
            fill.Width=(int)(track.Width*Math.Max(0,Math.Min(1,ratio)));
            fill.Height=track.Height;
        }));
    }
    string[] Lines(string key){return Encoding.UTF8.GetString(assets[key]).Split('\n');}
    static string Hash(Stream stream){
        using(var sha=SHA256.Create())return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").ToLowerInvariant();
    }
    static bool Valid(string path,string digest,long length=-1){
        if(!File.Exists(path)||(length>=0&&new FileInfo(path).Length!=length))return false;
        using(var stream=File.OpenRead(path))return Hash(stream)==digest;
    }
    static void Commit(string temp,string dest,string hash){
        if(!Valid(temp,hash))throw new InvalidDataException("File verification failed for "+Path.GetFileName(dest)+". Please retry.");
        if(File.Exists(dest))File.Replace(temp,dest,null);else File.Move(temp,dest);
    }
    static void Assemble(string dest,string hash,params byte[][] chunks){
        if(Valid(dest,hash))return;
        string temp=dest+".tmp";
        using(var stream=File.Create(temp))foreach(var bytes in chunks)stream.Write(bytes,0,bytes.Length);
        Commit(temp,dest,hash);
    }

    HttpWebResponse Open(string url) {
        Uri uri=new Uri(url);
        for(int hop=0;hop<5;hop++){
            stop.Token.ThrowIfCancellationRequested();
            if(uri.Scheme!="https"||!uri.IsDefaultPort||!new[]{"github.com","raw.githubusercontent.com",
                "release-assets.githubusercontent.com","objects.githubusercontent.com"}.Contains(uri.Host))
                throw new InvalidDataException("Unexpected download address. Please retry later.");
            var req=(HttpWebRequest)WebRequest.Create(uri);
            req.UserAgent="Dooramp95-Windows-Starter";
            req.AllowAutoRedirect=false;
            req.Timeout=30000;
            req.ReadWriteTimeout=45000;
            active=req;
            var response=(HttpWebResponse)req.GetResponse();
            if(response.StatusCode==HttpStatusCode.OK)return response;
            using(response){
                string redirect=response.Headers["Location"];
                if(String.IsNullOrEmpty(redirect))throw new WebException();
                uri=new Uri(uri,redirect);
            }
        }
        throw new WebException();
    }
    void Download(string label,string url,string dest,long limit,string hash){
        stop.Token.ThrowIfCancellationRequested();
        string temp=dest+".part";
        try{
            Report(label,"Connecting to GitHub…",(double)complete/total);
            using(var response=Open(url))
            using(var source=response.GetResponseStream())
            using(var output=File.Create(temp)){
                long size=response.ContentLength;
                if(size>limit)throw new InvalidDataException("Unexpected file size. Download stopped.");
                var timer=Stopwatch.StartNew();
                byte[] buffer=new byte[131072];
                long received=0;
                int n;
                while((n=source.Read(buffer,0,buffer.Length))>0){
                    stop.Token.ThrowIfCancellationRequested();
                    received+=n;
                    if(received>limit)throw new InvalidDataException("Unexpected file size. Download stopped.");
                    output.Write(buffer,0,n);
                    if(timer.ElapsedMilliseconds>=100||received==size){
                        long done=complete+received;
                        Report(label,String.Format("GitHub   /   {0:0.0} of {1:0.0} MB\nFiles stay on this PC for offline play.",done/1e6,total/1e6),(double)done/total);
                        timer.Restart();
                    }
                }
                if(size>=0&&received!=size)throw new WebException();
            }
            stop.Token.ThrowIfCancellationRequested();
            Commit(temp,dest,hash);
            complete+=new FileInfo(dest).Length;
        }finally{
            active=null;
            if(File.Exists(temp))File.Delete(temp);
        }
    }
    string GamePath(string id){return Path.Combine(games,id+".html");}
    byte[] ImageData(string spec){
        var s=spec.Split('|');
        byte[] data=File.ReadAllBytes(GamePath(s[0]));
        return Convert.FromBase64String(Encoding.ASCII.GetString(data,Int32.Parse(s[1]),Int32.Parse(s[2])));
    }
    string RuntimePath(string file){
        return Path.Combine(root,file=="electron.exe"?Title+".exe":file.Replace('/',Path.DirectorySeparatorChar));
    }
    string Prepare(){
        Report("Checking installed files","Looking for saved games and the Windows runtime.",0);
        assets.Clear();
        using(var zip=new ZipArchive(Resource("bundle"),ZipArchiveMode.Read)){
            foreach(var entry in zip.Entries)using(var stream=entry.Open())using(var buf=new MemoryStream()){
                stream.CopyTo(buf);
                assets.Add(entry.FullName,buf.ToArray());
            }
        }
        config=Lines("config.txt");
        root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Dooramp95","Launcher",config[0]+"-"+config[3].Substring(0,12));
        games=Path.Combine(root,"resources","games");
        Directory.CreateDirectory(games);
        var rows=Lines("games.txt").Select(line=>line.Split('|')).ToList();
        var runtime=Lines("runtime.txt").Select(line=>line.Split('|')).ToList();
        string runtimeZip=Path.Combine(root,config[1]);
        var missing=runtime.Where(f=>!Valid(RuntimePath(f[0]),f[2],Int64.Parse(f[1]))).ToList();
        var pending=rows.Where(f=>f[1]!="embedded"&&!Valid(GamePath(f[0]),f[3],Int64.Parse(f[2]))).ToList();
        bool needZip=missing.Count>0&&!Valid(runtimeZip,config[2]);
        complete=0;
        total=pending.Sum(f=>Int64.Parse(f[2]))+(needZip?158580937L:0L);
        if(needZip)Download("Downloading Electron for Windows","https://github.com/electron/electron/releases/download/v"+config[7]+"/"+config[1],runtimeZip,256000000,config[2]);
        if(missing.Count>0){
            Report("Preparing the Windows runtime","Verifying Electron and unpacking the runtime files.",(double)complete/Math.Max(1,total));
            using(var zip=ZipFile.OpenRead(runtimeZip)){
                foreach(var file in missing){
                    stop.Token.ThrowIfCancellationRequested();
                    var entry=zip.GetEntry(file[0]);
                    if(entry==null||entry.Length!=Int64.Parse(file[1]))throw new InvalidDataException("Unexpected Electron runtime file: "+file[0]);
                    var path=RuntimePath(file[0]);
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    entry.ExtractToFile(path+".tmp",true);
                    Commit(path+".tmp",path,file[2]);
                }
            }
        }
        if(File.Exists(runtimeZip))File.Delete(runtimeZip);
        int index=0;
        foreach(var row in pending){
            string title=String.Format("Downloading {0}   ·   {1} / {2}",row[0],++index,pending.Count);
            Download(title,Raw+row[1]+"/Play/Dooramp%2095.html",GamePath(row[0]),Int64.Parse(row[2]),row[3]);
        }
        Report("Opening your library","All "+rows.Count+" games are ready for offline play.",1);
        var classic=ImageData(config[5]);
        var text=Encoding.ASCII.GetBytes(Convert.ToBase64String(classic));
        foreach(var row in rows.Where(r=>r[1]=="embedded")){
            var id=row[0];
            Assemble(GamePath(id),row[3],assets[id+".0"],text,assets[id+".1"]);
        }
        Assemble(Path.Combine(games,"manifest.json"),config[4],assets["manifest.json"]);
        Assemble(Path.Combine(root,"resources","app.asar"),config[3],assets["app.0"],ImageData(config[6]),assets["app.1"],classic,assets["app.2"]);
        return RuntimePath("electron.exe");
    }
}

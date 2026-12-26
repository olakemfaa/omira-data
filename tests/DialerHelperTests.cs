using System;
using Omira;

class DialerHelperTests {
    static int passed;
    static void Expect(bool result, string description) {
        if (!result) throw new Exception(description);
        passed++;
    }
    static bool Zoom(Launch a,long t) { return a.Take(t,true,false,false,true); }
    static void Scenarios(string page) {
        const string start = "Dialing with Zoom | OMIRA DATA";
        Expect(Focus.LaunchTitle(start) && !Focus.LaunchTitle(page+" | OMIRA DATA"),"only explicit launch");
        foreach(string scenario in new[]{"mouse motion","normal typing","new launch after clicking Omira"}) {
            var a=new Launch();
            a.Pointer(0,false); // movement is not a switch, text keys are never observed
            a.Pointer(1,true);
            Expect(!Zoom(a,10) && !Zoom(a,49) && Zoom(a,50), scenario);
            Expect(!Zoom(a,100) && !Zoom(a,200), "only one recovery for two appearances");
        }
        foreach (int delay in new[]{65,120,250,800}) {
            var a=new Launch();
            a.Pointer(1,false); a.Pointer(2,false); // down and up, even within one sample
            Expect(!Zoom(a,delay) && !Zoom(a,delay+40),"taskbar tap "+delay);
        }
        foreach(uint button in new uint[]{1,4,16,64,256}) {
            var a=new Launch();
            Zoom(a,20);
            a.Pointer(button,false);
            Expect(!Zoom(a,60),"late press in grace period");
        }
        var gesture=new Launch();
        Expect(!gesture.Take(1,true,true,false,false) && !Zoom(gesture,300) && !Zoom(gesture,400),"Alt or Windows");
        var unrelated=new Launch();
        Expect(!unrelated.Take(10,true,false,true,false) && !Zoom(unrelated,100) && !Zoom(unrelated,150),"third app first");
        var closed=new Launch();
        Zoom(closed,5);
        Expect(!closed.Take(45,false,false,false,true) && !Zoom(closed,100),"panel opened or connected");
        var late=new Launch();
        Expect(!Zoom(late,1800) && !Zoom(late,4500),"mid-ring");
        var background=new Launch();
        Expect(!background.Take(10,false,false,false,true) && !Zoom(background,55),"no signal if browser in background");
        var stopped=new Launch();
        Zoom(stopped,5); stopped.Cancel();
        Expect(!Zoom(stopped,50),"exit or input monitor unavailable");
        var refused=new Launch();
        Zoom(refused,1);
        Expect(Zoom(refused,45) && !Focus.Confirmed(false,false,false) && !Zoom(refused,100),"Windows denied focus");
        Expect(Focus.MinimizeMode(true,true,false,false,true)==7,"direct focus");
        Expect(Focus.MinimizeMode(false,false,true,true,true)==6,"denied, Omira next");
        Expect(Focus.MinimizeMode(false,false,true,false,true)==0,"denied, different window next");
        Expect(Focus.MinimizeMode(false,false,false,true,true)==0,"user switched");
        Expect(Focus.MinimizeMode(false,false,true,true,false)==0,"gesture or signal ended");
        Expect(Focus.MinimizeMode(true,false,true,true,true)==0,"pending focus");
        Console.WriteLine(page+" launch policy passed");
    }
    static void Main() {
        Scenarios("Manual dial");
        Scenarios("Dialer");
        Expect(Focus.IsOmira("https://omiradata.com/sales/manual"),"manual");
        Expect(Focus.IsOmira("https://omiradata.com/sales/dialer"),"campaign");
        foreach (string other in new[]{"https://other.test","https://omiradata.com.example.test",
            "http://omiradata.com","https://omiradata.com:8051","https://omiradata.com@other.test",null})
            Expect(!Focus.IsOmira(other),"wrong origin");
        Expect(Focus.IsMain("zoom","Zoom Workplace",false),"workplace");
        Expect(!Focus.IsMain("zoom","Zoom Meeting",false),"meeting");
        Expect(!Focus.IsMain("zoom","Zoom Workplace",true),"dialog");
        Expect(!Focus.IsMain("other","Zoom Workplace",false),"unrelated process");
        Expect(Focus.IsBrowser("chrome") && Focus.IsBrowser("msedge") && !Focus.IsBrowser("other"),"browsers");
        Expect(!Focus.Confirmed(true,false,true) && !Focus.Confirmed(true,true,false),"unconfirmed switch");
        Expect(Focus.Confirmed(true,true,true),"confirmed return");
        Console.WriteLine("{0} dialer helper checks passed",passed);
    }
}

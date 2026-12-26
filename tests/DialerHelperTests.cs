using System;
using System.Linq;
using Omira;

class DialerHelperTests {
    static int passed;
    static void Expect(bool result, string description) {
        if (!result) throw new Exception(description);
        passed++;
    }
    static void Main() {
        const string manual = "OMIRA DATA - Manual dial | OMIRA DATA";
        const string auto = "Dialer | OMIRA DATA - Google Chrome";
        const string start = "OMIRA DATA - Dialing with Zoom | OMIRA DATA";
        const string origin = "https://omiradata.com";
        Func<string[],bool> manualButtons = names => names.Contains("Open Zoom Phone") || names.Contains("Calling, 0:01");
        Func<string[],bool> campaignButtons = names => names.Contains("Zoom Phone controls") || names.Contains("I did not place this call");
        Expect(Focus.Eligible(origin+"/sales/manual",manual,manualButtons,()=>false),"manual");
        Expect(Focus.Eligible(origin+"/sales/dialer",auto,campaignButtons,()=>true),"auto");
        Expect(!Focus.Eligible(origin+"/sales/dialer",auto,campaignButtons,()=>false),"idle campaign");
        Expect(!Focus.Eligible(origin+"/sales/manual",manual,n=>n.Contains("Open Zoom Phone"),()=>false),"idle manual");
        Expect(!Focus.Eligible(origin+"/sales/manual",manual,n=>n.Contains("Open Zoom Phone") || n.Contains("Calling, 0:19"),()=>false),"late call");
        Expect(!Focus.Eligible(origin+"/sales/manual",auto,campaignButtons,()=>true),"wrong page");
        Expect(Focus.Eligible(origin+"/r/leads/sample",start,n=>false,()=>false),"new launch signal");
        foreach (string other in new[]{"https://other.test","https://omiradata.com.example.test",
            "http://omiradata.com","https://omiradata.com:8051","https://omiradata.com@other.test",null})
            Expect(!Focus.Eligible(other,start,n=>true,()=>true),"wrong origin");
        Expect(Focus.IsMain("zoom","Zoom Workplace",false),"workplace");
        Expect(!Focus.IsMain("zoom","Zoom Meeting",false),"meeting");
        Expect(!Focus.IsMain("zoom","Zoom Workplace",true),"dialog");
        Expect(!Focus.IsMain("other","Zoom Workplace",false),"unrelated process");
        Expect(Focus.IsBrowser("chrome") && Focus.IsBrowser("msedge") && !Focus.IsBrowser("other"),"browsers");
        Expect(Focus.Uninterrupted(100,500,100,100),"automatic switch");
        Expect(!Focus.Uninterrupted(490,500,490,100),"deliberate click");
        Expect(!Focus.Uninterrupted(100,500,510,100),"new input");
        Expect(!Focus.Uninterrupted(100,500,100,1850),"timeout");
        Expect(Focus.KeepPin(100,true,true),"cover on launch");
        Expect(!Focus.KeepPin(100,false,true),"release on minimize");
        Expect(!Focus.KeepPin(100,true,false),"release on navigation or ended call");
        Expect(!Focus.KeepPin(4500,true,true),"release on timeout");
        Console.WriteLine("{0} dialer helper checks passed",passed);
    }
}

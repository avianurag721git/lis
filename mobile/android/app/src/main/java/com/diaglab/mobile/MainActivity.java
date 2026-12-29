package com.diaglab.mobile;

import android.Manifest;
import android.os.Build;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
    ArrayList<String> permissions = new ArrayList<>();
    permissions.add(Manifest.permission.CAMERA);
    permissions.add(Manifest.permission.RECORD_AUDIO);
    permissions.add(Manifest.permission.ACCESS_FINE_LOCATION);
    permissions.add(Manifest.permission.ACCESS_COARSE_LOCATION);
    if (Build.VERSION.SDK_INT >= 33) {
      permissions.add(Manifest.permission.POST_NOTIFICATIONS);
    }
    requestPermissions(permissions.toArray(new String[0]), 1001);
  }
}
